import type { HttpContext } from '@adonisjs/core/http'
import type StreamExtensionService from '../stream/stream_extension.js'
import {
  httpStreamTarget,
  type StreamResult,
  type StreamProducer,
  type EmitMetric,
  type WithSpan,
} from '../stream/stream_extension.js'
import { buildToolLoopProducer, ToolLoopDial, type ToolLoopExecutor } from '../tools/tool_loop.js'
import {
  resolveMaxRounds,
  resolveMaxToolResultChars,
  resolveMaxToolsPerRound,
  roundCarryChars,
} from '../config/tool_bounds.js'
import { advertisedTools, resolveToolRegistry } from '../tools/tool_gate.js'
import type { ToolRegistry } from '../tools/tool_gate.js'
import { parseToolConfirmationHeader } from '../tools/tool_confirmation.js'
import { noteDroppedConfirmations } from '../tools/tool_gate.js'
import type ToolExecutorService from '../tools/tool_executor.js'
import type AIProviderRegistry from '../egress/ai_provider_registry.js'
import type ProviderCircuit from '../egress/provider_circuit.js'
import type { ProviderCircuitKey } from '../egress/provider_circuit.js'
import type TenantLivenessWatcher from '../access/tenant_liveness_watcher.js'
import type AiRateLimiter from '../cost/ai_rate_limiter.js'
import { DISABLED_AI_RATE_LIMITER, providerKeyFingerprint } from '../cost/ai_rate_limiter.js'
import type AiIdempotencyService from '../async/idempotency.js'
import {
  clientScope,
  type AiIdempotencyScope,
  type AiOperationDescriptor,
  type CachedSseResponse,
} from '../async/idempotency.js'
import {
  authorizeAiAccess,
  resolveRequestTenant,
  resolveRetrievalScope,
} from '../access/access_gate.js'
import {
  encodeQueryVector,
  nearestNeighbour,
  planSemanticCache,
  resolveSemanticCacheTtlMs,
  resolveSemanticIndexEntries,
  semanticCacheScope,
  shareableEntry,
} from '../cost/semantic_cache.js'
import type { SemanticCacheOutcome, SemanticCachePlan } from '../cost/semantic_cache.js'
import { reportSemanticCacheOutcome } from '../cost/semantic_cache_report.js'
import { renderAiRefusal } from '../runtime/refusal_terminus.js'
import {
  enforceCostGate,
  nextCallHold,
  readCostBudget,
  resolveCostSettings,
  type CostBudgetQuota,
  type CostBudgetSnapshot,
  type CostPlan,
} from '../cost/cost_gate.js'
import {
  enforceChatResidency,
  enforceEmbeddingResidency,
  judgeChatEgress,
  resolveResidencyPosture,
} from '../egress/residency_gate.js'
import { resolveModelPriceVerdict } from '../cost/cost_gate.js'
import { resolveTaskRequirements } from '../async/task_requirements.js'
import { clampToModelBound } from '../config/model_catalog.js'
import { resolveModelCatalog, resolveModelCatalogSettings } from '../egress/model_catalog.js'
import { DEFAULT_AI_ROUTE_ORDER, routeModel } from '../egress/model_router.js'
import { resolveRerouteConsent } from '../egress/reroute_consent.js'
import {
  isProviderAllowListed,
  providerAllowedModels,
} from '../egress/tenant_provider_selection.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import type { PolicyResolution } from '../compliance/policy_engine.js'
import type { ProviderCircuitState } from '../egress/provider_circuit.js'
import recordingStreamTarget from '../stream/recording_target.js'
import {
  buildRetrievalContext,
  injectMemoryTurns,
  reconstructAssistantText,
  type FenceNeutralizationStats,
} from '../retrieval/context_builder.js'
import { enforceInjectionClassifier, type InjectionInput } from '../access/injection_gate.js'
import {
  boundedFragmentGate,
  composeOutputGate,
  type RedactionStats,
} from '../extraction/output_gate.js'
import { createDlpStats } from '../extraction/output_dlp.js'
import type { OutputWindowStats } from '../stream/output_window.js'
import {
  buildSourcesFrame,
  provenanceOf,
  type RetrievedProvenance,
} from '../retrieval/sources_frame.js'
import type ConversationMemoryService from './conversation_memory_service.js'
import type { ResolvedMemorySession } from './conversation_memory_service.js'
import {
  auditPrincipalMac,
  type PrincipalMac,
  noopAuditSink,
  noopRetrievalAuditSink,
  type AiGatewayAuditEvent,
  type AiGatewayAuditSink,
  type AiRetrievalAuditEvent,
  type AiRetrievalAuditSink,
} from '../audit/audit_seam.js'
import AIException, { httpStatusForAiCode } from '../runtime/ai_exception.js'
import { disposeHostSeamScope, hostSeamScopeFor } from '../runtime/host_seam.js'
import type { HostSeamScope } from '../runtime/host_seam.js'
import { aiMessage, requestImageParts } from '../runtime/content_parts.js'
import { admitVisionRequest, resolveVisionSettings } from '../images/image_gate.js'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'
import type RetrievalService from '../retrieval/retrieval_service.js'
import type { QueryEmbedding } from '../retrieval/retrieval_service.js'
import type { VectorMatch } from '../retrieval/vector_store_service.js'
import { resolveRetrievalLimit } from '../retrieval/retrieval_limit.js'
import type {
  AiConfig,
  AIRetrievalConfig,
  AIToolHostDefinition,
  AIToolsConfig,
  RetrievalScope,
  RedactOutput,
} from '../config/define_config.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type {
  AIMessage,
  AIProviderContract,
  AIStreamRequest,
  AIToolDefinition,
  StreamFragment,
} from '../config/ai_provider_contract.js'
import {
  AI_IDEMPOTENCY_MAX_BYTES,
  AI_INJECTION_STRUCTURAL_METRIC,
  AI_OUTPUT_DLP_METRICS,
  AI_OUTPUT_REDACTED_METRIC,
  AI_SPAN,
  AI_TOKENS_QUOTA,
  DEFAULT_AI_MAX_PROMPT_CHARS,
  DEFAULT_AI_MAX_TOKENS,
  DEFAULT_MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT,
  MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT,
  DEFAULT_MAX_CONTEXT_CHARS,
  DEFAULT_MAX_CONTEXT_ITEMS,
  DEFAULT_MAX_QUERY_CHARS,
  DEFAULT_MEMORY_MAX_CHARS,
  DEFAULT_MEMORY_MAX_TURNS,
  AI_MODEL_SUNSET_ANNOUNCED_METRIC,
  AI_PROVIDER_CIRCUIT_REROUTED_METRIC,
  AI_BUDGET_REMAINING_HEADER,
  AI_BUDGET_WARNING_HEADER,
  AI_COST_SOFT_THRESHOLD_METRIC,
  AI_RESPONSE_UNCACHEABLE_METRIC,
} from '../config/constants.js'
import { resolveStreamTimeoutMs } from '../config/stream_timeout.js'
import { callerModelRejection } from '../audit/caller_bounds.js'

/**
 * R6 (D13-I6). What a refusal on `/ai/chat` records, built before the first await.
 *
 * MUTABLE AND NARROWED, which is the shape the invariant asks for and the reason it can exist at
 * all: `chat()`'s catch now covers the whole request, including the three seams that were wrapped
 * by nothing, so a refusal before step 1 answers has to be renderable. A record assembled at the
 * point of failure cannot be, which is what eleven hand-written refusal sites were.
 *
 * `tenantId` is null until the tenant is resolved and the writer refuses to invent one. A refusal
 * before then is a refusal with no tenant to file it under, which is what `resolveRequestTenant`'s
 * own 404 already was.
 */
interface ChatRefusalAttribution {
  tenantId: string | null
  principalHash: PrincipalMac | null
  provider: string | null
  model: string | null
  idempotentReplay: boolean
}

/** The chat request body. Everything else in the body is ignored. */
interface ChatBody {
  messages: AIMessage[]
  model?: string | undefined
  maxTokens?: number | undefined
  sessionId?: string | undefined
  /** Opt-in RAG: retrieve matches for `query` and fold them into the context as data. */
  retrieve?: { query: string; limit?: number | undefined } | undefined
}

export interface AiChatControllerDeps {
  stream: StreamExtensionService
  registry: AIProviderRegistry
  idempotency: AiIdempotencyService
  liveness: TenantLivenessWatcher
  /**
   * The provider-health circuit, read here for two things the spine cannot do: choosing
   * a re-route candidate when `config.ai.providerCircuit.reroute` is on, and putting a
   * real `Retry-After` on the refusal. The spine still owns the authoritative admit.
   */
  circuit: ProviderCircuit
  /**
   * The regulatory-policy engine. Present only when the host configured
   * `config.ai.compliance`; absent leaves every egress ungoverned by profile, exactly
   * as it was before the engine existed.
   */
  policyEngine?: AiPolicyEngine | undefined
  config: AiConfig | undefined
  /**
   * Per-tenant integer metrics (satisfied by core's `MetricsService.emitMetric`).
   * Optional and best-effort; used to surface `ai_output_redacted` when a host
   * `config.ai.redactOutput` hook changed or aborted output. Defaults to a no-op.
   */
  emitMetric?: EmitMetric
  /** The per-key request rate limiter. Default: a disabled limiter. */
  rateLimiter?: AiRateLimiter
  /**
   * A read-only view of the tenant's currency budget, for the `X-Ai-Budget-Remaining`
   * header (satisfied by core's `QuotaService`). Optional and best-effort: it informs the
   * client, it never gates. The enforcement is the fail-closed reserve on the same quota,
   * which is the streaming spine's job, not this one's.
   */
  costBudget?: CostBudgetQuota | undefined
  /**
   * The retrieval service, for opt-in RAG. Present only when the host
   * configured embeddings; absent means a `retrieve` request is a 400. Resolved
   * lazily by the route so non-RAG chat is unaffected when embeddings are off.
   */
  retrieval?: RetrievalService | undefined
  /** The attribution seam. Default: the no-op sink. */
  audit?: AiGatewayAuditSink | undefined
  /** The retrieval attribution seam (for the RAG step). Default: the no-op sink. */
  retrievalAudit?: AiRetrievalAuditSink | undefined
  /**
   * Conversation memory. Present only when the host configured
   * `config.ai.memory`; absent (or `.enabled` false) leaves chat stateless and
   * `sessionId` its opaque idempotency-scope meaning. When active, the gateway
   * mints/validates the HMAC-bound session, replays prior turns, and persists the
   * completed exchange.
   */
  memory?: ConversationMemoryService | undefined
  /**
   * The tool executor. Present only when the host configured
   * `config.ai.tools`; absent leaves chat tool-free with ZERO overhead (the
   * plain `provider.stream` closure runs byte-for-byte as before). When present
   * AND the per-tenant registry advertises at least one read tool, the request
   * runs the multi-round tool loop inside the same single pump.
   */
  tools?: ToolExecutorService | undefined
  /**
   * Structured drop/telemetry log for the tool loop (satisfied by the app
   * logger's `warn`). Used only to surface a `maxToolsPerRound` drop (never a
   * silent cap). Optional; defaults to no-op.
   */
  log?: ((message: string) => void) | undefined
  /**
   * Span wrapper (satisfied by core's `TelemetryService.withSpan`), threaded here
   * as well as into the spine so the phases that run BEFORE the first streamed
   * byte are inside the trace. Defaults to a passthrough, so a host with no OTel
   * SDK pays nothing. See {@link AI_SPAN}.
   */
  withSpan?: WithSpan | undefined
}

/**
 * A resolved tool-loop plan for one request: the FULL registry the
 * executor gates a call against, the read-only subset advertised to the model,
 * and the tools config block carrying the loop bounds. Absent means plain chat.
 */
interface ToolLoopPlan {
  readonly fullSet: ToolRegistry
  readonly advertised: AIToolDefinition[]
  readonly toolsConfig: AIToolsConfig
  readonly executor: ToolLoopExecutor
}

/**
 * Who this request runs against, once selection is done.
 *
 * `model` is present only when the SELECTION decided it, which today means a
 * re-route that a declared catalog chose the destination for. Absent leaves the
 * model exactly where it was, the request's own or the provider's default, so an
 * ordinary chat turn resolves its model the way it always did.
 *
 * It is a pair rather than a bare provider because a model name belongs to the
 * provider that serves it. Selection used to answer with the provider alone, and a
 * re-route therefore carried the client's requested name across to a vendor that
 * had never heard of it: the request that was supposed to survive one provider
 * being down instead failed at the second one, and the failure was recorded against
 * that second provider's circuit as though IT were unhealthy too.
 */
interface ChatSelection {
  readonly provider: AIProviderContract
  readonly model?: string | undefined
  /**
   * The output ceiling the catalog row declared, carried out of the routing decision.
   *
   * W7. `RouteChoice` already carried the whole entry and the re-route helper DROPPED it,
   * returning a provider and a model id, so the one field on the row that bounds what this
   * request may cost never left the routing phase. Absent means the selection came from the
   * provider registry rather than from a catalog row, which is the ordinary chat path: there
   * is no row, so there is no declared bound, and nothing is invented.
   */
  readonly maxOutputTokens?: number | undefined
}

/**
 * The single choke point: every model call flows through `chat`, in
 * the ARCHITECTURE.md sequence order, which is deliberate: authorization
 * first (a denied caller spends nothing), reserve before the provider call
 * (inside the streaming spine), settle/release in its finally, and the
 * response idempotency-cached only when it completed.
 *
 * All dependencies are container singletons resolved by the route closure and
 * injected here, so this module never value-imports the eager core barrels
 * and unit-tests with doubles. Instantiated per request (it is stateless).
 *
 * ContextSeal constraint (a kernel guarantee, doc-level here): no code below runs
 * a tenant-scoped model query. When retrieval runs inside the stream, that query
 * MUST run under this request's own tenant scope, or the kernel's ContextSeal
 * refuses it with a typed 500.
 */
export default class AiChatController {
  constructor(private readonly deps: AiChatControllerDeps) {}

  /**
   * Open the request's root span and run the gateway inside it. Everything below
   * is one phase of {@link AI_SPAN}; before this wave the only span in the whole
   * package started at the provider dial, so a request that spent most of its
   * time in retrieval or the input guard was attributed entirely to the model.
   *
   * The root carries no tenant attribute because the tenant is resolved inside
   * (step 1), and a span cannot be given attributes it does not have yet. Each
   * phase below sets `tenant.id` itself, which is where a trace search for a
   * tenant actually lands.
   */
  async chat(ctx: HttpContext): Promise<void> {
    // R6 (D13-I6). THE ATTRIBUTION RECORD, BUILT BEFORE THE FIRST AWAIT AND NARROWED AS FACTS ARE
    // LEARNED. It exists here rather than at eleven refusal sites because the catch below is the
    // whole request now: a refusal that happens before the tenant is resolved has to be
    // renderable, and a record assembled at the point of failure cannot be.
    //
    // `tenantId` is null until step 1 answers, and the writer below refuses to invent one. That is
    // the honest shape rather than a gap: a refusal before the tenant is known is a refusal with
    // no tenant to file it under, which is what `resolveRequestTenant`'s own 404 already was.
    const attribution: ChatRefusalAttribution = {
      tenantId: null,
      principalHash: null,
      provider: null,
      model: null,
      idempotentReplay: false,
    }
    try {
      await this.#span(AI_SPAN.request, { op: 'chat' }, () => this.#chat(ctx, attribution))
    } catch (error) {
      // THE THREE SEAMS THIS CLOSES were wrapped by nothing: `parseChatBody`,
      // `validateIdempotencyKeyHeader` and `#selectProvider`. A body the parser refused, a
      // malformed `Idempotency-Key` and a residency denial on a re-route candidate all left this
      // controller as an exception, answering the framework's default body shape where every other
      // endpoint answers `{ error: <code> }`, and writing no attribution row at all. The eleven
      // hand-written `#failChatPreflight` sites are gone with it, which is why the count was load
      // bearing: deleting the method made the compiler name every one of them.
      await renderAiRefusal(ctx, error, async (refusal) => {
        const tenantId = attribution.tenantId
        if (tenantId === null) return
        // A BUG IS RECORDED AS A BUG rather than skipped, which is the gate chain's posture and
        // was not chat's: `#failChatPreflight` returned false on a non-`AIException` and wrote
        // nothing, so a `TypeError` in a chat preflight left no attribution while the same bug in
        // the other three operations left one. `'error'` is the same word the retrieval preflight
        // already uses for exactly this.
        const reason = refusal instanceof AIException ? refusal.aiCode : 'error'
        await this.#auditSafe({
          tenantId,
          principalHash: attribution.principalHash,
          provider: attribution.provider,
          model: attribution.model,
          idempotentReplay: attribution.idempotentReplay,
          outcome: 'failed_preflight',
          reason,
          tokensSettled: 0,
          fragments: 0,
          occurredAt: new Date().toISOString(),
          modelVersion: null,
          latencyMs: null,
          // Every refusal that reaches here is before the cost gate produced a plan (the gate's
          // own refusals come through here too), so there is nothing priced to record. The ONE
          // refusal with real figures is the step-7 `failed_preflight` arm, which renders through
          // the same terminus with its own richer attribution rather than being exempt.
          estimatedCostMicros: null,
          actualCostMicros: null,
        })
      })
    } finally {
      // Chat is not on the gate chain, so it releases its own seam-scope latch. Without this the
      // raw-socket `close` listener outlives the request, which the disconnect spec pins.
      disposeHostSeamScope(ctx)
    }
  }

  /**
   * Run a phase inside its span. Passthrough when no host tracer is wired.
   *
   * Fail-open on the TRACER, never on the phase. `withSpan` is a host-supplied
   * seam (an OTel SDK, a sampler, whatever the operator wired), and this wrapper
   * now sits on the request path in seven places including one that runs after
   * the stream has completed. A tracer that throws must not be able to skip the
   * terminal SSE frame, the idempotency save or the settled audit row: that would
   * turn a telemetry bug into a hung client and an audit intent with nothing
   * after it, which is the exact shape a crash mid-effect has.
   *
   * So the phase's own outcome is captured and replayed: `fn`'s error propagates
   * as `fn`'s error (and is still recorded on the span, because it is re-thrown
   * inside the wrapper), while a wrapper that throws without ever running `fn`
   * falls back to running it untraced. The one thing that never happens is a
   * request failing for a reason the tenant did not cause.
   */
  async #span<T>(
    name: string,
    attrs: Record<string, string | number | boolean>,
    fn: () => Promise<T>
  ): Promise<T> {
    const withSpan = this.deps.withSpan
    if (!withSpan) return fn()

    let outcome: { ok: true; value: T } | { ok: false; error: unknown } | undefined
    try {
      await withSpan(name, attrs, async () => {
        try {
          outcome = { ok: true, value: await fn() }
        } catch (error) {
          outcome = { ok: false, error }
          // Re-thrown so the host's span still records the exception and sets an
          // error status; the caught copy above is what the caller actually sees.
          throw error
        }
      })
    } catch {
      /* the wrapper's own failure is resolved from `outcome` below */
    }
    if (outcome === undefined) return fn()
    if (outcome.ok) return outcome.value
    throw outcome.error
  }

  async #chat(ctx: HttpContext, attribution: ChatRefusalAttribution): Promise<void> {
    const ai = this.deps.config

    // 1. Tenant + membership gate (403s, before any cost).
    const tenant = await resolveRequestTenant(ctx)
    await authorizeAiAccess(ctx, tenant, ai)
    // R6. The first fact the refusal row needs, learned as soon as it exists.
    attribution.tenantId = tenant.id

    // 1-policy. Resolve which regulatory obligations govern this request, once, here.
    //    Early on purpose: every audit row this request writes stamps the resulting
    //    policy digest, and the first of those is the fail-closed intent row that lands
    //    before the provider is dialed. Resolving lazily at the egress gate would leave
    //    the intent row claiming the call was ungoverned. This never throws and never
    //    refuses; the refusal is the residency gate's, which keeps that guard to one
    //    emission site.
    await this.deps.policyEngine?.forRequest(ctx, tenant)

    // 2. Request validation (400s, still before any cost).
    const body = parseChatBody(ctx.request.body(), ai)
    const worstCase = resolveWorstCase(body.maxTokens, ai)

    const principal = resolvePrincipal(ctx, ai)
    const principalHash = auditPrincipalMac(tenant.id, principal)
    attribution.principalHash = principalHash
    attribution.model = body.model ?? null

    // Action-tool confirmation tokens. The client echoes them
    // back in X-Ai-Tool-Confirmation to authorize an action a human agreed to. Their
    // presence SUPPRESSES the idempotency cache entirely (step 3 + step 4): the cache
    // key MACs {tenant, principal, session, headerKey} and NOT the token, so a client
    // that keeps its Idempotency-Key across the confirming retry (what every HTTP
    // retry layer does) would otherwise get a cache HIT and replay the SAME challenge
    // frame forever, never reaching the executor. No error, no metric distinguishes
    // that livelock from working, so a confirming request must not be cacheable.
    // T9: the parse separates LIVE entries from dropped ones and says why each was
    // dropped, and `noteDroppedConfirmations` is what makes the drop loud. `confirmations`
    // is the live list from here on, so every reader below is asking about tokens that
    // could still authorize something. The idempotency decision two blocks down is the one
    // whose MEANING changes: a request carrying only dead tokens is an ordinary request and
    // is cacheable again, where before one stale token made it permanently uncacheable.
    const confirmations = noteDroppedConfirmations(
      parseToolConfirmationHeader(ctx.request.header('x-ai-tool-confirmation')),
      tenant.id
    )

    // 3. Idempotency scope: only with a well-formed header AND a resolvable principal
    //    (a cached response must never be shareable across unknown callers, so
    //    principal-less requests get no idempotency at all) AND no confirmation token
    //    presented (a confirming request is never cache-served and never cached).
    // N4. The validation used to sit inside `headerKey !== undefined && confirmations.length === 0`,
    // so a request carrying a confirmation header never validated its key and never emitted
    // `guard.ai_idempotency_key`: the counter read zero on the path somebody was probing. The
    // suppression is a parameter now and the mint decides nothing, because a controller deciding
    // when to validate is the whole of the defect.
    const scope = clientScope({
      tenantId: tenant.id,
      principal,
      headerKey: ctx.request.header('idempotency-key'),
      sessionId: body.sessionId ?? null,
      suppressed: confirmations.length > 0,
    })

    // 3b. The operation MAC: what the client actually asked for, as opposed to the
    //     scope the answer may be shared within. Computed once and used for every
    //     lookup and every save, so a key reused for a different ask is refused rather
    //     than replayed. Only computed when something will address an entry with it,
    //     so a request that is neither idempotent nor shareable pays nothing.
    //
    // R3. MEMOISED RATHER THAN CONDITIONAL, because two readers now ask for it: the caller's own
    // idempotency scope below and the shared cache's plan. The shipped form was
    // `scope || sharing.shareable ? operationMac(...) : null`, which needed the sharing decision
    // in hand first and therefore made the plan's own inputs depend on a fragment of the plan.
    // One thunk, one computation, and the property that made the condition worth having is kept:
    // a request that addresses nothing calls nothing.
    let memoisedOpMac: string | null = null
    const askMac = () =>
      (memoisedOpMac ??= this.deps.idempotency.operationMac(describeChat(body, worstCase)))

    // 3c. The SHARED answer cache, as ONE value. A separate decision from the client's
    //     own replay scope above, and a stricter one: that scope hands a caller back
    //     their own answer, this one hands them somebody else's. It is only taken when
    //     the request has been proven principal-invariant, because the operation MAC
    //     binds the ASK and deliberately not the resolved document ACL, so
    //     byte-identical requests from two colleagues are not the same question.
    //
    // R3 (D13-I3). This was SEVEN locals and two independent derivations of one fact, and the two
    // disagreed: the similarity tier's eligibility was re-tested at its call site four hundred
    // lines below, over four conditions that did not include the retrieval service, so a host with
    // a distance ceiling and no embedding backend had the exact tier report a miss here and the
    // similarity method report one on its way out. One plan now, minted once, and the call site
    // switches on its discriminant. The bucket is the SAME operation MAC over the SAME descriptor
    // with the messages taken out, which is everything the client decided that is not the text:
    // deriving it that way rather than from a hand-picked tuple is what makes it total, so the day
    // the descriptor grows a field two asks differing only by that field stop being one question
    // without anybody remembering to come back.
    const plan = planSemanticCache({
      config: ai?.semanticCache,
      principal,
      sessionId: body.sessionId ?? null,
      hasRetrieval: body.retrieve !== undefined,
      mayUseTools: Boolean(this.deps.tools && ai?.tools),
      hasToolConfirmation: confirmations.length > 0,
      // R4 (D13-I4). WHICH CALLER-VARYING HOOKS THIS DEPLOYMENT WIRED, read off the config tree
      // the scan derives the set from. Every entry is required, so the day a twelfth
      // context-bearing hook is declared this object does not compile.
      hooks: {
        authorizeAIAccess: ai?.authorizeAIAccess !== undefined,
        authorizeAudit: ai?.audit?.authorizeAudit !== undefined,
        authorizeHandoff: ai?.companion?.authorizeHandoff !== undefined,
        authorizeIngestion: ai?.embedding?.authorizeIngestion !== undefined,
        authorizeTool: ai?.tools?.authorizeTool !== undefined,
        classifier: ai?.injection?.classifier !== undefined,
        // `handler` is a member of `AIToolHostDefinition`, so it is wired per TOOL rather than
        // once per deployment, and its verdict is `covered-by-request` under `tool_loop`: the
        // rung that refuses a request which could reach a tool refuses it whether or not this
        // registry happens to be populated right now. Answering "is a handler wired" with a
        // registry walk would be a per-caller `resolveTools` call before the cheapest possible
        // cache lookup, which inverts the point of having a cache.
        handler: Boolean(this.deps.tools && ai?.tools),
        redactOutput: ai?.redactOutput !== undefined,
        resolvePrincipal: ai?.resolvePrincipal !== undefined,
        resolveTools: ai?.tools?.resolveTools !== undefined,
        retrievalFilter: ai?.retrieval?.retrievalFilter !== undefined,
      },
      tenantId: tenant.id,
      mac: askMac,
      messages: body.messages,
      bucket: () =>
        this.deps.idempotency.operationMac({ ...describeChat(body, worstCase), messages: [] }),
      retrieval: this.deps.retrieval,
    })
    const opMac = plan.kind === 'off' ? (scope !== null ? askMac() : null) : plan.opMac
    const sharedScope = plan.kind === 'off' ? null : plan.sharedScope

    // 4. Replay: same bytes, no reservation, no provider call, no charge. A
    //    key-reuse conflict throws here (422 idempotency_key_reused), before the
    //    provider is ever consulted, and is audited as a preflight failure like the
    //    other fail-closed refusals.
    // The caller's OWN entry is consulted before the shared one, and the order is
    // load-bearing rather than tidy. An `Idempotency-Key` is a promise this package
    // made about retry safety; satisfying it with an answer computed for somebody else
    // would keep the promise's letter and break the thing it was made for. A caller
    // with their own entry sitting there must be served that one.
    const replaySources: readonly {
      readonly scope: AiIdempotencyScope
      readonly outcome: 'replayed' | 'shared_replay'
    }[] = [
      ...(scope !== null ? [{ scope, outcome: 'replayed' as const }] : []),
      ...(sharedScope !== null ? [{ scope: sharedScope, outcome: 'shared_replay' as const }] : []),
    ]

    // R3. Which source served, as a value, so the exact tier's whole verdict is ONE expression
    // below rather than a metric call inside the loop and a second one after it.
    let servedBy: 'replayed' | 'shared_replay' | null = null
    for (const source of replaySources) {
      if (opMac === null) break
      let cached: CachedSseResponse | null
      try {
        // `kind: 'sse'` is what this controller can replay: it writes frames to an
        // open socket, so a body-shaped entry is not something it could serve.
        cached = await this.deps.idempotency.lookup(source.scope, opMac, {
          op: 'chat',
          kind: 'sse',
        })
      } catch (error) {
        // R6. The per-site attribution object is gone with the per-site renderer. Everything it
        // carried, the tenant, the principal hash and the requested model, is on the record
        // `chat()` built before its first await, and `idempotentReplay` is false on every path
        // that reaches the catch because a replay that served is not a refusal.
        throw error
      }
      if (cached) {
        this.#replay(ctx, cached, ctx.request.header('last-event-id'))
        servedBy = source.outcome
        // A replay performs no egress, so it writes no intent row. It still writes
        // a row of its own: the client received an answer, and without this the
        // operation-bound cache and the intent/settle pair would combine into a
        // blind spot where a served response left no evidence at all. `outcome`
        // distinguishes the caller's own answer from a shared one, which is the
        // difference between a retry and a disclosure.
        await this.#auditSafe({
          tenantId: tenant.id,
          principalHash,
          provider: null,
          model: body.model ?? null,
          outcome: source.outcome,
          reason: null,
          tokensSettled: cached.result.tokensSettled,
          fragments: cached.result.fragments,
          idempotentReplay: true,
          occurredAt: new Date().toISOString(),
          modelVersion: null,
          latencyMs: null,
          // A replay performs no egress, so it costs nothing and is metered at nothing.
          // Null would claim it was never metered, which would make replays invisible in
          // a spend reconciliation instead of visibly free.
          estimatedCostMicros: ai?.cost ? 0 : null,
          actualCostMicros: ai?.cost ? 0 : null,
        })
        break
      }
    }

    // R3. THE EXACT TIER'S WHOLE VERDICT, in one expression over the plan's discriminant.
    //
    // The three series of `ai_semantic_cache_total` partition the ELIGIBLE requests, so exactly
    // one of them may be incremented per request. The shipped code stated that in a comment here
    // and held it with a predicate, `willTrySimilarity`, which a second predicate four hundred
    // lines down was supposed to agree with and did not. The discriminant replaces both: on
    // `exact+similarity` the near tier owns the verdict and reports it where it runs, and on
    // `exact` the miss is the whole answer and is reported here.
    //
    // IT IS REPORTED HERE AND NOT AT THE NEAR TIER'S JUNCTION ON PURPOSE, which is a denominator
    // question rather than a tidiness one. Provider selection, residency and the rate limiter all
    // sit between the two points, and a shareable request refused by one of them was eligible and
    // did miss the cache. Deferring the `exact` miss past those gates would quietly drop every
    // refused request out of the hit rate's denominator, which is the measurement going wrong in
    // the direction that flatters the feature.
    // The `off` test is the TYPE'S and not a readability choice: `reportSemanticCacheOutcome`
    // takes a `ReportableSemanticCachePlan`, so an ineligible request cannot be reported at all
    // and this site has to prove eligibility before it can name an outcome.
    if (plan.kind !== 'off') {
      const exactOutcome: SemanticCacheOutcome | null =
        servedBy === 'shared_replay'
          ? 'hit'
          : servedBy === null && plan.kind === 'exact'
            ? 'miss'
            : null
      if (exactOutcome !== null) {
        reportSemanticCacheOutcome(this.deps.emitMetric, tenant.id, plan, exactOutcome)
      }
    }
    if (servedBy !== null) return

    // 5. Provider selection (default-deny; AIException statuses propagate:
    //    403 provider_not_allowed / 503 provider_unavailable / 500 config_missing),
    //    plus residency, plus the opt-in re-route when the selected provider's health
    //    circuit is open. Every one of those gates runs again for a re-route candidate.
    const selection = await this.#selectProvider(ctx, tenant, ai, body.model ?? null)
    const provider = selection.provider
    // What actually gets dialed, from here down. Selection has the last word over
    // the body: on the paths where they differ, the body names a model belonging to
    // a provider this request is no longer going to.
    const chosenModel = selection.model ?? body.model
    // W7. `resolveWorstCase` ran at step 2, before anything had been routed, so it could only
    // clamp the request against the DEPLOYMENT ceiling. The model that was then chosen may
    // declare a lower one, and until now nothing read it: the field was documented, validated
    // at admission as a positive integer, carried on the admitted row and consumed by nobody,
    // so a tenant routed to a 4k model under a 32k ask reserved and dialled for 32k. The clamp
    // can only LOWER, which is why it is safe to apply after the idempotency MAC was taken
    // over the ask: the MAC describes what the caller requested and this describes what the
    // chosen model will be asked for.
    const dialWorstCase = clampToModelBound(worstCase, selection.maxOutputTokens)
    const circuitKey = circuitKeyFor(provider)

    // Attribution base, shared by the RAG-preflight failure paths and the
    // stream-resolution switch. Preflight failures leave headers unsent (the
    // spine's commit-point contract), so a real status still applies.
    const auditBase = {
      tenantId: tenant.id,
      principalHash,
      provider: provider.name as string | null,
      // Selection's model when selection decided one, the request's own otherwise,
      // and null when neither named one and the adapter's default is what runs. The
      // point of preferring selection is that a row naming a model the request never
      // reached is worse than a row naming none: it is what somebody reconciles a
      // bill against. Null here still means "whatever that provider defaults to",
      // which is what this column has always meant on a request that named nothing.
      model: chosenModel ?? null,
      idempotentReplay: false,
    }
    // R6. The same two facts on the refusal record, so every site that used to hand `auditBase` to
    // a renderer of its own is covered by the one catch without having to. The record only ever
    // narrows: it carried the REQUESTED model until here and carries the CHOSEN one from here,
    // which is the same preference `auditBase` states above and for the same reason.
    attribution.provider = provider.name
    attribution.model = chosenModel ?? null

    // 5-injection. Input-side prompt-injection detection (OWASP LLM01),
    //    defense-in-depth and NEVER the isolation control (structural role
    //    separation plus tenant isolation is). A host classifier's block verdict refuses each
    //    user turn HERE, before any memory mint, rate-limit hit or reserve, so a
    //    blocked request spends nothing and is audited failed_preflight with the
    //    pinned 400. The classifier's own error is fail-open by default; async is
    //    free because this runs on input, before the first streamed byte.
    // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
    // catch owns every refusal now, so a wrapper whose only job was to render one is a no-op.
    await this.#span(AI_SPAN.inputGuard, { 'tenant.id': tenant.id }, () =>
      enforceInjectionClassifier(
        ctx,
        tenant,
        ai?.injection,
        userTurnInputs(body.messages),
        this.deps.emitMetric
      )
    )

    // 5a. Conversation memory session, pre-cost. When memory is
    //     enabled AND a principal is resolvable, a supplied sessionId is validated
    //     (a forged token 400s HERE, before any reservation, via the shared
    //     preflight path) and an absent one mints a new server-owned session whose
    //     token is handed back on X-Ai-Session. Without a principal memory is inert
    //     (the ai_memory doctor check warns), and a mint writes nothing until a
    //     turn completes, so a never-finished request leaves zero Redis state.
    const memory = this.deps.memory
    let memorySession: ResolvedMemorySession | undefined
    let mintedSessionToken: string | undefined
    // The memory-view snapshot time: a purge that lands after this
    // instant tombstones the session, and the late `append` below is dropped so
    // an in-flight turn cannot resurrect just-erased history.
    let memorySnapshotAt: number | undefined
    if (memory?.enabled && principal !== null) {
      memorySnapshotAt = Date.now()
      // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
      // catch owns every refusal now, so a wrapper whose only job was to render one is a
      // no-op.
      if (body.sessionId !== undefined) {
        memorySession = memory.resolveSession(body.sessionId, tenant.id, principal)
      } else {
        const minted = memory.mintSession(tenant.id, principal)
        memorySession = { storageKey: minted.storageKey }
        mintedSessionToken = minted.token
      }
    }

    // 5b. Document-ACL preflight, BEFORE the rate limiter so a RAG
    //     request refused by the per-user ACL (or the fail-closed default)
    //     spends nothing, matching /ai/retrieve (a refused caller must not burn a
    //     rate-limit hit). Only the cheap authorization resolves here; the metered
    //     query embed stays after the limiter (6a).
    let retrievalScope: RetrievalScope | undefined
    // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
    // catch owns every refusal now, so a wrapper whose only job was to render one is a no-op.
    retrievalScope = await this.#retrievePreflight(ctx, tenant, body, ai, principalHash)

    // 5c. Per-key request rate limit, pre-flight so a 429/503 lands
    //     before any reservation or byte. A replay already returned above, so a
    //     cached response never consumes the provider key's rate budget. Wrapped
    //     like the reserve/retrieval preflights so a refusal returns the pinned
    //     `{ error: <code> }` body (e.g. `rate_limited`) and is audited, instead of
    //     escaping to the framework's default exception renderer.
    // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
    // catch owns every refusal now, so a wrapper whose only job was to render one is a no-op.
    await (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({
      op: 'chat',
      tenantId: tenant.id,
      fingerprint: providerKeyFingerprint(provider),
    })

    // 5d. Tool-loop planning. Only when the host opted into tools AND
    //     the executor is wired (the route injects it solely then), so a non-tool
    //     chat pays ZERO overhead. Resolve the per-tenant registry behind the
    //     default-deny gate; when it advertises at least one read tool this request
    //     becomes a multi-round tool loop, and the per-request executor is bound
    //     now (cheap, side-effect-free). A `resolveTools` throw is a fail-closed
    //     preflight refusal (before any byte), mapped to its pinned status like the
    //     other preflights.
    let toolPlan: ToolLoopPlan | undefined
    if (this.deps.tools && ai?.tools) {
      // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
      // catch owns every refusal now, so a wrapper whose only job was to render one is a
      // no-op.
      const fullSet = await resolveToolRegistry(ctx, tenant, ai.tools)
      const advertised = advertisedTools(fullSet, ai.tools)
      if (advertised.length > 0) {
        // A conditionally-required capability: a tool loop against a
        // provider that does not declare `capabilities.tools` fails CLOSED
        // (403 provider_not_allowed), rather than advertising tools the provider
        // will silently drop and answering as if tool calling were unavailable.
        if (provider.capabilities.tools !== true) {
          throw new AIException(
            'provider_not_allowed',
            'the selected provider does not support tool calling'
          )
        }
        toolPlan = {
          fullSet,
          advertised,
          toolsConfig: ai.tools,
          executor: this.deps.tools.forRequest(ctx, tenant, fullSet, principalHash, confirmations),
        }
      }
    }

    // 6. The stream itself: the liveness handle (also covering the RAG query
    //    embed), a recording tee for the idempotency cache, the spine for the rest.
    //    A tool loop is admitted only under the per-tenant in-flight cap (Phase
    //    2a): the (N+1)th concurrent stream is refused pre-commit with a 429
    //    `too_many_concurrent`, so a flood of expensive multi-round loops cannot
    //    starve the connection pool. Plain chat acquires uncapped and never throws.
    let liveness: { signal: AbortSignal; dispose: () => void }
    // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
    // catch owns every refusal now, so a wrapper whose only job was to render one is a no-op.
    liveness = this.deps.liveness.acquire(
      tenant.id,
      toolPlan ? { maxConcurrent: resolveMaxConcurrent(toolPlan.toolsConfig) } : {}
    )
    // R8 (D13-I8). `onOverflow` IS REQUIRED, so this construction site had to decide what an
    // overflow means, and what it means is a counted outcome. The cap silently dropped four
    // things, the idempotency save, the shared cache copy, the semantic-index append and the
    // memory turn, and the metric fires once where the fact is observed rather than at each of
    // them: three of the four would otherwise stay behind a boolean the next consumer also reads
    // as a boolean. The drops themselves are unchanged and deliberate.
    const recorder = recordingStreamTarget(httpStreamTarget(ctx), {
      onOverflow: () => this.deps.emitMetric?.(tenant.id, AI_RESPONSE_UNCACHEABLE_METRIC, 1),
      maxBytes: AI_IDEMPOTENCY_MAX_BYTES,
    })
    // The output gate: the mandatory byte bound first and last, with the built-in
    // decidable detectors and the optional host redaction hook inside a sliding
    // window between them. Because it runs at the single fragment choke point
    // (upstream of the recording tee), whatever it emits is what the client, the
    // idempotency cache, and conversation memory all see.
    const redactionStats: RedactionStats = { redactions: 0 }
    const windowStats: OutputWindowStats = { diverged: false }
    const dlpStats = createDlpStats()
    const fragmentGate = composeOutputGate({
      bound: boundedFragmentGate,
      ctx,
      tenant,
      dlp: ai?.outputDlp,
      redactOutput: ai?.redactOutput,
      redactionStats,
      windowStats,
      dlpStats,
    })
    let result: StreamResult
    // Set at the moment the provider is dialed, so `latencyMs` measures the call and
    // not the gate chain in front of it. Undefined on every path that never reached
    // the stream, which is exactly when there is no latency to report.
    let startedAt: number | undefined
    // The resolved currency position for this request, or null when the cost governor is
    // not configured (the inert path, byte-for-byte today).
    let costPlan: CostPlan | null = null
    // What the similarity tier learned about this ask, carried to the save below. Null
    // whenever the tier did not run or its embed did not happen, and the index write is
    // gated on it rather than on the config, so nothing is ever remembered under a
    // vector this request did not actually get.
    let remember: { readonly model: string; readonly vector: readonly number[] } | null = null
    try {
      // 6-pre. The SIMILARITY tier of the shared cache: was something close enough to
      //     this already answered for somebody else? It sits here, and not on the gate
      //     chain, because chat is the only operation it applies to and chat's sequence
      //     is hand-written (see gate_chain.ts): a stage every other operation would
      //     have to declare `null` for is a stage that never runs.
      //
      //     The position is the argument. It is AFTER provider selection and its
      //     residency verdict, AFTER the rate limiter, and inside the liveness handle so
      //     the embed is cancelled when the client goes away. It is BEFORE the cost gate,
      //     the intent row and the provider call, which is what keeps a near hit the
      //     cheap thing it is supposed to be. It cannot go where the exact replay is, at
      //     step 4, because that lookup's whole contract is that it reserves nothing and
      //     calls nothing, and this one spends a metered embed.
      // R3 (D13-I3). ONE CONDITION, AND IT IS THE PLAN'S DISCRIMINANT.
      //
      // This was a four-clause gate, and the clauses were a re-derivation of a decision taken four
      // hundred lines up: `willTrySimilarity` read the retrieval service, this site read
      // `askText`, `sharedScope`, `opMac` and `probeBucket` and not the service, and the two fell
      // out of step. B2 added the missing clause; what it could not do was make a fifth clause
      // unwritable. There is no clause to add now, because every precondition the tier has is a
      // member of the arm that carries it: `plan.retrieval` is required, so the method below has
      // no branch for its absence, and `askText`, `bucket` and `ceiling` are non-null by type.
      //
      // Boot also refuses the configuration that exhibited the double count, through the
      // `semantic-cache-tier` relation, which is why the fix-order row expected this to become
      // latent rather than fixed. It did not: `acknowledgeInertSimilarityTier` admits exactly that
      // posture on purpose, so the configuration stays reachable and the discriminant is what
      // makes the disagreement inexpressible rather than merely absent.
      if (plan.kind === 'exact+similarity') {
        const near = await this.#nearReplay(ctx, tenant, ai, plan, {
          body,
          principalHash,
          signal: liveness.signal,
        })
        // The similarity tier owns the verdict for every request that reaches it, and it hands it
        // back as DATA. Nothing inside that method emits a metric, so a path returning without
        // reporting is not a shape it has.
        reportSemanticCacheOutcome(this.deps.emitMetric, tenant.id, plan, near.outcome)
        if (near.served) return
        remember = near.remember
      }

      // 6a. RAG augmentation, on a cache MISS only: run the metered
      //     query embed + scoped search under the ALREADY-resolved document ACL
      //     (5a), and fold the fenced matches into the context as untrusted
      //     user-role DATA, bounded so the ASSEMBLED prompt stays within
      //     maxPromptChars. A retrieval failure (over budget, embed error)
      //     fails the request BEFORE the stream commits, with the pinned status.
      let messages: AIMessage[]
      // The provenance of what RAG actually retrieved, reported to the client as
      // the `sources` preamble frame. Empty on every non-RAG path.
      let provenance: readonly RetrievedProvenance[] = []
      // Whether the caller asked for RAG at all, hoisted so the span attribute is a
      // boolean rather than an expression reaching into the request body. Telemetry
      // reads only from names like this one (invariant I11).
      const retrievalRequested = body.retrieve !== undefined
      // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
      // catch owns every refusal now, so a wrapper whose only job was to render one is a
      // no-op.
      const retrieved = await this.#span(
        AI_SPAN.retrieval,
        { 'tenant.id': tenant.id, 'requested': retrievalRequested },
        () =>
          this.#applyRetrieval(
            ctx,
            tenant,
            body,
            ai,
            principalHash,
            retrievalScope,
            liveness.signal
          )
      )
      messages = retrieved.messages
      provenance = retrieved.provenance

      // 6b. Conversation memory replay. Load the session's prior
      //     turns (a store/decrypt failure degrades to none, never fails the chat)
      //     and prepend them AFTER retrieval, bounded to the budget left under
      //     maxPromptChars so the assembled prompt stays within it.
      if (memory && memorySession) {
        const prior = await memory.load(tenant.id, memorySession.storageKey)
        messages = injectMemoryTurns(messages, prior, resolveMemoryBudget(messages, ai))
      }

      // 6b-vision. Whether this model may be sent a picture at all, before the
      //     picture is priced and long before it is dialed. Three declarations have to
      //     agree (the rail, the adapter's serializing ceiling, the host's list of
      //     models that can see) and a request carrying images against a model this
      //     host has not declared is a 403, never a quiet flattening to text: a scan
      //     that silently dropped the page would answer off the words around it, and an
      //     invented reading is worse than a refusal because it looks like an answer.
      //
      //     A text-only turn short-circuits on the image count, which is every chat
      //     turn today: the chat body parser accepts string content only, so pictures
      //     reach a provider through the extraction surface rather than this one. The
      //     gate is here anyway, because the thing it must never be is a check the next
      //     path that assembles messages forgets to make.
      const images = requestImageParts(messages)
      const visionVerdict = admitVisionRequest({
        imageCount: images.length,
        provider: provider.name,
        providerVision: provider.capabilities.vision,
        model: chosenModel ?? provider.defaultModel ?? '',
        settings: resolveVisionSettings(ai?.vision),
      })
      if (!visionVerdict.ok) {
        const refusal = new AIException(
          'provider_not_allowed',
          `this model cannot be sent images: ${visionVerdict.detail}`
        )
        throw refusal
      }

      // 6b-cost. The currency cost gate, on the ASSEMBLED prompt and before any
      //     reservation. It sits here rather than earlier because this is the first point
      //     the real input side is known: retrieval and memory both add characters, and
      //     estimating before them would under-reserve exactly the requests that cost the
      //     most. A model the host's price book does not cover is refused 402 here, having
      //     spent nothing and held nothing.
      // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
      // catch owns every refusal now, so a wrapper whose only job was to render one is a
      // no-op.
      costPlan = await this.#span(
        AI_SPAN.costGate,
        { 'tenant.id': tenant.id, 'provider': provider.name },
        () =>
          enforceCostGate(
            {
              tenant,
              provider: provider.name,
              model: chosenModel ?? provider.defaultModel ?? '',
              promptChars: assembledPromptChars(messages),
              // The request's own deadline, which the price-book race composes on top of. The
              // liveness handle is the right parent here: when the client is gone there is
              // nothing left to price.
              signal: liveness.signal,
              // Images are priced by area, so they travel as geometry rather than
              // being folded into the character count. Empty for a text-only
              // request, which prices exactly as it did before vision existed.
              images,
              // One round's output cap, with the round COUNT and the prompt growth
              // beside it. Multiplying the cap by the rounds was not the aggregate:
              // it scaled the output term and left the request fee and the whole
              // input side reserved once for a request that pays both on every
              // round. A tool loop also grows its own prompt, re-sending the model's
              // answers and the tool results it collected, so the carry is what the
              // ceilings this host set allow one round to leave for the next.
              maxOutputTokens: dialWorstCase,
              ...(toolPlan
                ? {
                    calls: resolveMaxRounds(toolPlan.toolsConfig.maxRounds),
                    carryPerCall: {
                      outputTokens: dialWorstCase,
                      // C2 (D2-I2), AND THIS SIDE LANDS SECOND. The carry covered the
                      // tool RESULTS a round collects and not the tool CALLS it
                      // re-sends, matching a settle that measured `content` only. Now
                      // that `appendedTurnChars` prices `name + arguments`, a hold that
                      // kept the old shape is a hold the settle runs past, and
                      // `QuotaService.settle` CLAMPS: the excess stops being recorded
                      // rather than being refused, so the budget reads healthy while
                      // real spend goes by. The billing spec's equality case caught it
                      // at 111,544 against a hold of 111,400.
                      //
                      // The fix order insists on this direction and not the other. Widen
                      // the hold while the settle still measures `content` and the tenant
                      // is held for more than can ever be settled, so the hold refuses
                      // requests that were affordable. Fix what is MEASURED first, then
                      // what is HELD.
                      chars: roundCarryChars({
                        tools: toolPlan.advertised,
                        maxToolsPerRound: toolPlan.toolsConfig.maxToolsPerRound,
                        maxToolResultChars: toolPlan.toolsConfig.maxToolResultChars,
                        maxToolArgsChars: toolPlan.toolsConfig.maxToolArgsChars,
                      }),
                    },
                  }
                : {}),
            },
            ai
          )
      )

      // The client's own view of the budget, best-effort and set BEFORE the stream
      // commits (an SSE response cannot grow headers once it has flushed). A client that
      // learns it is near the ceiling can slow down; one that only finds out through a
      // 402 cannot. Both headers are omitted when nothing is budgeted, because a header
      // reading "unlimited" is worse than no header at all.
      if (costPlan) await this.#writeBudgetHeaders(ctx, tenant, ai)

      // 6c. The durable intent row, FAIL-CLOSED, immediately before the provider is
      //     dialed. No intent on disk, no egress: a process that dies between the
      //     provider call and the settled write would otherwise leave no trace that
      //     the call happened at all, even though tokens were spent. This is the
      //     action-tool pattern (`#claimAndAuditIntent`) generalized to chat, and
      //     an intent with no settled row is exactly what a crashed mid-effect looks
      //     like, which is the point rather than a gap.
      // R6. The try/catch that used to wrap this is GONE rather than re-pointed: `chat()`'s
      // catch owns every refusal now, so a wrapper whose only job was to render one is a
      // no-op.
      await this.#auditSpan('intent', () =>
        this.#audit().append({
          ...auditBase,
          outcome: 'intent',
          reason: null,
          tokensSettled: 0,
          fragments: 0,
          occurredAt: new Date().toISOString(),
          modelVersion: null,
          latencyMs: null,
          // The estimate lands on the INTENT row, where it is evidence of what was
          // authorized; the settled row carries what was actually spent. The gap between
          // the two is the only way to tell after the fact whether the estimator is
          // calibrated, which is what makes a clamp diagnosable rather than mysterious.
          estimatedCostMicros: costPlan?.worstCaseMicros ?? null,
          actualCostMicros: null,
        })
      )

      // Hand the freshly minted session token back only once the request is about
      // to stream: a preflight failure above never emits it, so the token maps
      // solely to a session a turn actually reached.
      if (mintedSessionToken) ctx.response.response.setHeader('X-Ai-Session', mintedSessionToken)

      const request: AIStreamRequest = { messages, model: chosenModel, maxTokens: dialWorstCase }
      startedAt = Date.now()

      // The producer + reservation. A tool request runs the multi-round loop
      // INSIDE this same single pump (one reservation = perRound × maxRounds, one
      // commit, monotonic ids, aggregated StreamResult), so the aggregate budget
      // is enforced for free by the pipeline's `budgetExhausted` at that worst
      // case. A plain chat keeps the byte-for-byte provider.stream closure and the
      // single per-request reservation.
      let produce: StreamProducer = (signal) => provider.stream(request, signal)
      let reservationWorstCase = dialWorstCase
      // What the loop actually did, filled in as it runs and read once at settle. A
      // plain chat leaves it null and is metered as the single call it is.
      let toolDial: ToolLoopDial | null = null
      if (toolPlan) {
        const maxRounds = resolveMaxRounds(toolPlan.toolsConfig.maxRounds)
        reservationWorstCase = dialWorstCase * maxRounds
        // C2. A CLASS AND NOT A LITERAL, which is what makes the interlock real: a
        // structurally identical `{ calls: 0, extraPromptChars: 0 }` is not assignable to a
        // class with `#` private fields, so no caller can forge a dial that skips the
        // round admission the loop's one mutator demands.
        toolDial = new ToolLoopDial()
        produce = buildToolLoopProducer({
          dial: toolDial,
          tenantId: tenant.id,
          provider,
          baseRequest: request,
          tools: toolPlan.advertised,
          executor: toolPlan.executor,
          perRoundMaxTokens: dialWorstCase,
          maxRounds,
          maxToolsPerRound: toolPlan.toolsConfig.maxToolsPerRound,
          maxToolCallsPerRequest: toolPlan.toolsConfig.maxToolCallsPerRequest,
          surfaceToolArgs: toolPlan.toolsConfig.surfaceToolArgs,
          // Per-round rate limit: rounds >= 2 consult the limiter so
          // the denial-of-wallet rail counts every upstream call. A denial throws
          // an AIException; headers are already flushed, so the spine renders it as
          // an in-band `event: error` frame and the last text stands.
          onBeforeRound: async () => {
            await (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({
              op: 'chat',
              tenantId: tenant.id,
              fingerprint: providerKeyFingerprint(provider),
            })
          },
          log: this.deps.log,
          emitMetric: this.deps.emitMetric,
        })
      }

      result = await this.deps.stream.stream(recorder.target, produce, {
        label: 'ai:chat',
        tenant,
        quota: AI_TOKENS_QUOTA,
        worstCase: reservationWorstCase,
        // THE BOUND SITS BESIDE THE THING IT BOUNDS, and that is not only taste.
        // `check-ai-invariant-8.mjs` reads a thirty-line window after a spine call for
        // this option, which is its declared reach, and C2's and C4's comments pushed
        // this line to the thirty-fifth: the guard went red naming a path whose bound
        // was wired four lines further down than it could see. An options object whose
        // members a reader cannot take in at once is also one a guard cannot, so the
        // answer is the order rather than a wider window or shorter prose.
        validateFragment: fragmentGate,
        // The currency hold rides beside the token hold. The spine reserves this one
        // FIRST and gives it back if the token reserve then fails.
        cost: costPlan
          ? {
              // Q2: the plan is carried whole rather than having three of its fields copied out
              // here and three more at the extraction controller, which gave the
              // `(quota, worstCase, meter)` triple three authors and two places to drift.
              plan: costPlan,
              // X8. Round 1, which for this path is the whole aggregate and therefore the exact
              // number it reserved before the brands existed: a chat request makes one call to
              // the spine, and the tool loop's rounds are inside the producer rather than being
              // separate `stream()` calls. `nextCallHold`'s docblock names that loop as a future
              // consumer of per-round holds rather than one served today.
              hold: nextCallHold(costPlan, 1),
              // Read once, in the settle. `toolUsage` is captured rather than copied
              // because the loop is still filling it in while the stream runs.
              // `.progress()` and not the dial: the settle SPREADS this and a class's
              // accessors live on the prototype. See `ToolLoopDial.progress`.
              ...(toolDial === null
                ? {}
                : { callProgress: () => (toolDial as ToolLoopDial).progress() }),
            }
          : undefined,
        circuitKey,
        // C4. Minted, not relayed. `ai?.timeoutMs` was passed straight through, so a host
        // that configured nothing streamed with no deadline at all.
        timeoutMs: resolveStreamTimeoutMs(ai?.timeoutMs),
        heartbeatMs: ai?.heartbeatMs,
        lastEventId: ctx.request.header('last-event-id'),
        livenessSignal: liveness.signal,
        // Retrieval provenance, written once before the model's first token. The
        // library reports what it retrieved; judging whether the answer used it is
        // the host's call, and it now has the inputs to make it.
        preamble: buildSourcesFrame(provenance),
        provider: provider.name,
        model: chosenModel,
      })
    } finally {
      liveness.dispose()
    }

    // The output-guard phase, spanned ONCE per stream rather than once per
    // fragment: a span per fragment would put thousands of microsecond spans on a
    // long answer, and the counts are attributes anyway. The span records the
    // OUTCOME of the guard; it does not contain the work, because both inspection
    // stages run inline in the pump and their cost is therefore inside
    // `ai.provider_call`. Best-effort and content-free throughout: how many
    // fragments the host redactor changed, and how many spans each detector
    // matched. Never the text of either.
    await this.#span(
      AI_SPAN.outputGuard,
      {
        'tenant.id': tenant.id,
        'redactions': redactionStats.redactions,
        'dlp_matches': dlpStats.matches.size,
      },
      async () => {
        if (redactionStats.redactions > 0) {
          try {
            this.deps.emitMetric?.(tenant.id, AI_OUTPUT_REDACTED_METRIC, redactionStats.redactions)
          } catch {
            /* metrics are best-effort */
          }
        }
        for (const [detector, count] of dlpStats.matches) {
          try {
            this.deps.emitMetric?.(tenant.id, AI_OUTPUT_DLP_METRICS[detector], count)
          } catch {
            /* metrics are best-effort */
          }
        }
      }
    )

    // The settled half of the intent/settle pair. Best-effort by physical
    // necessity (see #auditSafe), and the missing row is itself the signal: an
    // intent with nothing after it is what a crash mid-effect looks like.
    const settled = {
      ...auditBase,
      occurredAt: new Date().toISOString(),
      latencyMs: startedAt === undefined ? null : Date.now() - startedAt,
      estimatedCostMicros: costPlan?.worstCaseMicros ?? null,
    }

    /**
     * What the call actually cost, metered from the tokens the rail settled and clamped
     * to the hold for the same reason `QuotaService.settle` clamps: the reservation is the
     * ceiling, so a row claiming more than was ever held would contradict the ledger it is
     * supposed to be evidence for. An under-estimate shows up as this figure sitting flat
     * at the estimate while `ai_cost_estimate_clamped` climbs, which is exactly the pair a
     * reader needs to diagnose it after the fact.
     */
    // What the SPINE settled, not a second metering of the tokens it reports. The
    // difference is not cosmetic: `meter` folds in the per-request fee and the whole
    // estimated input charge, and re-deriving it here produced a number that agreed
    // with the rail only by coincidence. The extract path was moved off this exact
    // expression and this file was not opened, which is how the same defect survived
    // one door down.
    const actualCostMicros = (spentMicros: number | undefined): number | null =>
      costPlan === null ? null : (spentMicros ?? 0)

    // 7. Resolution. Committed outcomes end the SSE stream with a terminal `done`
    //    frame. Every path lands one attribution event on the audit seam.
    switch (result.outcome) {
      case 'failed_preflight': {
        // R6. THE RETURN-BASED REFUSAL, THROUGH THE SAME RENDERER. This arm is why a catch-based
        // terminus alone would not have been enough: chat refuses by RETURNING here, rendering its
        // own body from the spine's outcome, and pairing it with a `settled` row carrying real
        // cost figures that the catch-side record (`estimatedCostMicros: null`) cannot produce. So
        // one renderer serves two attributions rather than one of them being exempt, which is what
        // the zero-occurrence rule on `ctx.response.status(` is for.
        //
        // A breaker refusal knows roughly how long it will hold, so say so instead of leaving the
        // client to guess a backoff. Only this code carries the hint; the other pre-flight
        // failures have no honest number to offer, and it travels on the exception now because
        // that is where the terminus reads it from.
        const retryAfter =
          result.error === 'provider_circuit_open'
            ? this.deps.circuit.retryAfterSeconds(circuitKey)
            : undefined
        await renderAiRefusal(
          ctx,
          new AIException(result.error, 'the ai gateway refused before the stream committed', {
            ...(retryAfter === undefined ? {} : { retryAfterSeconds: retryAfter }),
          }),
          async () => {
            await this.#auditSafe({
              ...settled,
              outcome: 'failed_preflight',
              reason: result.error,
              tokensSettled: 0,
              fragments: 0,
              modelVersion: null,
              // NOT hard-coded zero. `failed_preflight` is returned from two places in the
              // spine: before any byte, where nothing was sent and zero is the truth, and
              // after the producer dialed the provider and the call failed before the first
              // fragment — where `#settleAndRelease` has already charged the fee plus the
              // whole input estimate. Only the spine can tell them apart, so it reports the
              // figure and this reads it. Hard-coding zero recorded a free request for money
              // the vendor billed, on an append-only row, throughout a provider incident.
              actualCostMicros: actualCostMicros(result.spentMicros),
            })
          }
        )
        return
      }
      case 'completed': {
        this.#finishSse(ctx, { outcome: 'completed' })
        // R8. NARROWED, because `frames` does not exist on the overflowed member. It used to be
        // `!recorder.overflowed` beside a `recorder.frames()` that answered an EMPTIED array,
        // which reads exactly like a response with nothing in it.
        const recording = recorder.recording()
        if (opMac !== null && recording.kind === 'complete') {
          const entry = {
            v: 5,
            kind: 'sse',
            op: opMac,
            frames: recording.frames,
            lastEventId: result.lastEventId,
            result: {
              tokensSettled: result.tokensSettled,
              fragments: result.fragments,
            },
            // Carry the minted token so a turn-1 replay re-emits X-Ai-Session.
            sessionToken: mintedSessionToken,
          } as const satisfies CachedSseResponse
          if (scope !== null) await this.deps.idempotency.save(scope, entry)
          // The shared copy is the same ANSWER under its own TTL, which is a staleness
          // window rather than a retry window, and with every per-caller artifact
          // projected out. `shareableEntry` is what stops the minted conversation
          // token riding along: a shareable request carries no `sessionId`, so memory
          // mints one for it, and replaying that token to the next caller would hand
          // them somebody else's conversation rather than somebody else's answer.
          // N5. This was TWO calls, `save` for the shared answer and `appendSemanticIndex` for the
          // row that points at it, and this site resolved the TTL separately for each: two facts
          // that have to agree, computed independently, three lines apart. One call now, off one
          // clock read inside the seam, and the row carries the deadline that read produced.
          //
          // Still gated on `remember` rather than on the config, for the reason it always was:
          // without a vector this request actually paid for there is nothing honest to file the
          // question under. What changed is that a shared answer with no filable question is now a
          // plain `save`, which is the honest shape, rather than the first half of a pair whose
          // second half was skipped.
          //
          // R3. The bucket is read OFF THE PLAN rather than off a local, and that collapses two
          // conditions into one: a vector exists only when the similarity tier ran, and the
          // similarity tier runs only on the arm that carries a bucket, so `remember !== null &&
          // probeBucket !== null` was two tests of one fact with no type relating them.
          if (plan.kind !== 'off') {
            const sharedTtlMs = resolveSemanticCacheTtlMs(ai?.semanticCache)
            if (plan.kind === 'exact+similarity' && remember !== null) {
              await this.deps.idempotency.rememberShareable(
                plan.sharedScope,
                shareableEntry(entry),
                {
                  mac: plan.opMac,
                  model: remember.model,
                  bucket: plan.bucket,
                  vector: encodeQueryVector(remember.vector),
                },
                {
                  ttlMs: sharedTtlMs,
                  maxEntries: resolveSemanticIndexEntries(ai?.semanticCache),
                }
              )
            } else {
              await this.deps.idempotency.save(plan.sharedScope, shareableEntry(entry), {
                ttlMs: sharedTtlMs,
              })
            }
          }
        }
        // Persist the completed exchange. Gated on !overflowed so the
        // frames are complete; best-effort inside `append`, so it never fails an
        // already-sent response.
        // R8's withdrawn claim lives here: this compiles with the overflow case unmentioned,
        // because TypeScript enforces no exhaustiveness outside an explicit `never` check. What
        // the union buys is that `frames` cannot be read without narrowing first.
        if (memory && memorySession && recording.kind === 'complete') {
          await this.#persistMemory(
            tenant.id,
            memorySession.storageKey,
            body,
            recording.frames,
            memorySnapshotAt
          )
        }
        await this.#auditSafe({
          ...settled,
          outcome: 'completed',
          reason: null,
          tokensSettled: result.tokensSettled,
          fragments: result.fragments,
          modelVersion: result.modelVersion ?? null,
          actualCostMicros: actualCostMicros(result.spentMicros),
        })
        return
      }
      case 'aborted': {
        this.#finishSse(ctx, { outcome: 'aborted', reason: result.reason })
        await this.#auditSafe({
          ...settled,
          outcome: 'aborted',
          reason: result.reason,
          tokensSettled: result.tokensSettled,
          fragments: result.fragments,
          modelVersion: result.modelVersion ?? null,
          actualCostMicros: actualCostMicros(result.spentMicros),
        })
        return
      }
      default:
        assertNever(result, 'stream outcome')
    }
  }

  /**
   * Resolve the provider this request streams through, past the default-deny allow-list,
   * the tenant's residency posture and the provider-health circuit.
   *
   * Re-routing is off by default and, when on, it re-enters the WHOLE gate chain against
   * the candidate. That is not ceremony. The residency posture, the allow-list and every
   * other decision were evaluated against the provider that was SELECTED, so quietly
   * retrying somewhere else is a residency bypass wearing a resilience costume: the
   * tenant who pinned their data to one jurisdiction would find their prompt at a second
   * vendor precisely when the first one was having a bad day. Reusing the first
   * provider's verdict for a second provider stays forbidden, flag or no flag.
   *
   * With no catalog declared, a candidate whose residency refuses therefore refuses the
   * REQUEST. It is not skipped in favour of a third option, because a silent walk down
   * the allow-list is how a posture gets bypassed one provider at a time, and because an
   * operator who turns re-routing on without widening residency should hear about it
   * loudly rather than discover it in an audit.
   *
   * With a catalog declared the destination comes from the router, and there the posture
   * is a FILTER rather than a refusal: a row it refuses is dropped, and the request
   * either goes to a row the posture does approve or, when the posture leaves nowhere to
   * go, stays where it was and the breaker answers 503. That is the same safety with a
   * different noise level, and the difference is worth knowing before an incident: an
   * operator whose posture is too narrow for their re-route config sees an ordinary
   * outage rather than a loud 403 telling them so. It is written here, on the doctor
   * check and in the guide, because all three used to state only the first sentence.
   */
  async #selectProvider(
    ctx: HttpContext,
    tenant: TenantModelContract,
    ai: AiConfig | undefined,
    model: string | null
  ): Promise<ChatSelection> {
    // Resolved once for the whole request and memoized on it, so the re-route branch
    // below re-evaluates the SAME obligations rather than calling the host resolver a
    // second time and risking two answers inside one request.
    const policy = await this.deps.policyEngine?.forRequest(ctx, tenant)
    const selected = this.deps.registry.forTenant(tenant, ai)
    // The request’s seam scope, built once here and handed down the re-route path, which is
    // what makes the three resolver calls this method used to make into one.
    const scope = hostSeamScopeFor(ctx)
    await enforceChatResidency(scope, tenant, selected.name, ai, policy, model)

    // Health first, and only then consent. A healthy request must not pay for a
    // lookup in the host's database to answer a question it never asks: whether this
    // tenant may be moved somewhere else only matters once somewhere else is on the
    // table.
    const circuit = this.deps.circuit
    if (circuit.state(circuitKeyFor(selected)) !== 'open') return { provider: selected }

    // The deployment flag AND this tenant's own answer. The flag alone used to be
    // the whole test, which made re-routing a property of the box rather than of the
    // contract: every tenant on a deployment with the flag on could be moved to a
    // second vendor, including the ones who are pinned to one by an agreement
    // nobody encoded anywhere the request path could see.
    if (!(await resolveRerouteConsent({ tenant, settings: circuit.settings }))) {
      return { provider: selected }
    }

    const candidate = await this.#rerouteCandidate(scope, tenant, selected, ai, policy, model)
    if (!candidate) return { provider: selected }

    // The whole chain again, from the top, for the candidate. Residency throws its own
    // 403 here and that refusal is the client's answer.
    await enforceChatResidency(
      scope,
      tenant,
      candidate.provider.name,
      ai,
      policy,
      candidate.model ?? model
    )
    try {
      this.deps.emitMetric?.(tenant.id, AI_PROVIDER_CIRCUIT_REROUTED_METRIC, 1)
    } catch {
      /* metrics are best-effort */
    }
    return candidate
  }

  /**
   * Where a re-route goes, and the model it runs when it gets there.
   *
   * Two paths, because a deployment that declared a model catalog has already said
   * which models can do what and a deployment without one has said nothing.
   *
   * **With a catalog**, the candidate comes out of {@link routeModel}: the same
   * capability, allow-list, residency, health and budget filters that pick a model
   * for an extraction, on the same data, with the same reject reasons written to the
   * same audit. That is the point of §C.4 in the plan, and the reason it is not a
   * second implementation of "walk a list and take the first one that answers".
   *
   * **Without a catalog** it is the old walk down `allowedProviders`, with one rule
   * added that should have been there from the start: a request that NAMED a model
   * is not re-routed at all. Model names are provider-specific, so carrying
   * `claude-opus-4-8` across to another vendor sends that vendor a name it has never
   * heard of, and the outcome is a 400 from the second provider that gets recorded
   * as a second provider failing. The catalog path does not need the rule, because
   * asking the router for that exact name over the catalog already answers whether
   * any other provider serves it.
   *
   * Nothing about this changes where a re-route is ALLOWED to go: the candidate
   * re-enters the whole gate chain either way.
   */
  async #rerouteCandidate(
    scope: HostSeamScope,
    tenant: TenantModelContract,
    selected: AIProviderContract,
    ai: AiConfig | undefined,
    policy: PolicyResolution | undefined,
    model: string | null
  ): Promise<ChatSelection | undefined> {
    const models = ai?.models
    if (models !== undefined)
      return this.#catalogRerouteCandidate(scope, tenant, selected, ai, policy, model)

    if (model !== null) return undefined
    for (const name of ai?.allowedProviders ?? []) {
      if (name === selected.name) continue
      const candidate = this.deps.registry.get(name)
      if (!candidate) continue
      if (this.deps.circuit.state(circuitKeyFor(candidate)) === 'open') continue
      return { provider: candidate }
    }
    return undefined
  }

  /**
   * The re-route candidate a declared catalog names, or undefined to stay put.
   *
   * A failure of the CATALOG or the TASK seam means "stay put", never "refuse". This
   * runs because a provider is already down, so a resolver that has also fallen over
   * must not convert an outage the breaker knows how to report (503, with a
   * `Retry-After`) into a different refusal about a rail the client cannot act on
   * either.
   *
   * The residency posture is the one deliberate exception, and it is somebody else's
   * rule meeting this one: `resolveResidencyPosture` is fail-closed for the whole
   * REQUEST, because a posture that cannot be read is not a posture that can be
   * assumed permissive. So a resolver that throws refuses with its own 403 here too,
   * rather than being downgraded to "stay put" by the method it happens to be called
   * from. It is resolved before the catalog so that refusal costs nothing.
   */
  async #catalogRerouteCandidate(
    scope: HostSeamScope,
    tenant: TenantModelContract,
    selected: AIProviderContract,
    ai: AiConfig | undefined,
    policy: PolicyResolution | undefined,
    model: string | null
  ): Promise<ChatSelection | undefined> {
    const models = ai?.models
    if (models === undefined) return undefined

    const task = resolveTaskRequirements({ declared: undefined, op: 'chat', models })
    if (!task.ok) return undefined

    // Before the catalog read, not after. It is the one call here that can refuse the
    // request outright, so paying for a catalog fetch first would be buying data for a
    // decision that is not going to be made.
    const posture = await resolveResidencyPosture(scope, tenant, ai)

    // ONE signal for the whole routing phase, and since W4 it is the REQUEST'S. It was a fresh
    // controller's signal that could never fire, which made `ModelCatalogRequest.signal`'s own
    // contract ("it fires on client disconnect") false for the only caller there is, and left a
    // catalog read and up to eight price-book probes running for a client that had hung up. Each
    // is still bounded by its own deadline; this is the other half, and it is the half the seam
    // documented and did not have.
    const routingSignal = scope.signal
    const catalog = await resolveModelCatalog({
      tenant,
      models,
      settings: resolveModelCatalogSettings(models),
      signal: routingSignal,
    })
    if (!catalog.ok) return undefined

    const outcome = await routeModel({
      models: catalog.models,
      request: {
        tenantId: tenant.id,
        requirements: task.requirements,
        // The model the client asked for, when it asked for one. Passing it means
        // the router looks for THAT model rather than any model: a second provider
        // that declares the same id (an OpenAI-compatible mirror of the same weights
        // is the ordinary case) is a legitimate re-route that keeps the client's
        // choice, and no other candidate can quietly take its place.
        named: model ?? undefined,
        imageMediaTypes: [],
        order: models.route?.order ?? DEFAULT_AI_ROUTE_ORDER,
      },
      seams: {
        isProviderRegistered: (name) => this.deps.registry.has(name),
        isProviderAllowed: (name) => isProviderAllowListed(name, ai),
        allowedModels: (name) => providerAllowedModels(name, ai),
        egressPermitted: (name, candidateModel) =>
          judgeChatEgress(posture, ai, policy, name, candidateModel) === undefined,
        circuitState: (name) => this.#circuitState(name),
        // Consent was established before this method was called, and re-asking the
        // host the same question inside one request is the thing every other seam
        // here is written to avoid.
        rerouteAllowed: () => Promise.resolve(true),
        ...(ai?.cost !== undefined
          ? {
              priceVerdict: (name, candidateModel) =>
                resolveModelPriceVerdict(
                  tenant,
                  { provider: name, model: candidateModel },
                  ai,
                  routingSignal
                ),
            }
          : {}),
      },
    })

    // `admitted: false` is the router handing a candidate to a downstream gate that
    // is about to refuse it, which on a re-route means there is nowhere better to be.
    if (!outcome.ok || !outcome.choice.admitted) return undefined
    // The router can legitimately answer with the provider we are already on, when
    // its circuit is half-open and the breaker is admitting a probe. That is not a
    // re-route, so it is not reported as one.
    if (outcome.choice.entry.provider === selected.name) return undefined

    const provider = this.deps.registry.get(outcome.choice.entry.provider)
    if (!provider) return undefined
    // W8. The one fact `effectiveStatus` hides: this model is announced to disappear and the
    // date has not come, so every filter reads it as active. Counted once per routed request
    // rather than guarded, because a guard here would fire for the whole window.
    if (outcome.choice.sunsetOn !== undefined) {
      try {
        this.deps.emitMetric?.(tenant.id, AI_MODEL_SUNSET_ANNOUNCED_METRIC, 1)
      } catch {
        /* metrics are best-effort */
      }
    }
    return {
      provider,
      model: outcome.choice.entry.id,
      // W7: carried out rather than dropped here. This return is the line the invariant names.
      ...(outcome.choice.entry.maxOutputTokens !== undefined
        ? { maxOutputTokens: outcome.choice.entry.maxOutputTokens }
        : {}),
    }
  }

  /** The circuit state for a provider by name, or `closed` when it is not registered. */
  #circuitState(providerName: string): ProviderCircuitState {
    const provider = this.deps.registry.get(providerName)
    if (provider === undefined) return 'closed'
    return this.deps.circuit.state(circuitKeyFor(provider))
  }

  /**
   * Tell the client where it stands against its currency budget, best-effort.
   *
   * Best-effort is a deliberate posture, not a shortcut. This is a courtesy signal, and
   * the hard stop is the fail-closed reserve on the quota rail a few lines later; letting
   * a Redis blip on an informational read refuse a request would trade a real capability
   * for a nicety. So a failed snapshot means no headers, never no answer.
   *
   * Nothing is emitted when the quota is unbudgeted. A header reading "unlimited" invites
   * a client to build against a number that will change the day an operator budgets it.
   */
  async #writeBudgetHeaders(
    ctx: HttpContext,
    tenant: TenantModelContract,
    ai: AiConfig | undefined
  ): Promise<void> {
    const quota = this.deps.costBudget
    if (!quota) return
    let snapshot: CostBudgetSnapshot | null
    try {
      snapshot = await readCostBudget(quota, tenant, resolveCostSettings(ai?.cost))
    } catch {
      return
    }
    if (!snapshot || snapshot.remaining === null) return

    const res = ctx.response.response
    res.setHeader(AI_BUDGET_REMAINING_HEADER, String(snapshot.remaining))
    if (snapshot.warned) {
      res.setHeader(
        AI_BUDGET_WARNING_HEADER,
        `${snapshot.spent} of ${snapshot.limit} ${snapshot.currency} micros spent`
      )
      try {
        this.deps.emitMetric?.(tenant.id, AI_COST_SOFT_THRESHOLD_METRIC, 1)
      } catch {
        /* metrics are best-effort */
      }
    }
  }

  #audit(): AiGatewayAuditSink {
    return this.deps.audit ?? noopAuditSink
  }

  #retrievalAudit(): AiRetrievalAuditSink {
    return this.deps.retrievalAudit ?? noopRetrievalAuditSink
  }

  /**
   * Chat attribution is best-effort by physical necessity: every chat audit fires
   * after the stream is committed (completed / aborted / replay) or on a failure
   * whose status is already sent (failed_preflight). A completed SSE stream cannot
   * be un-sent, so a fail-closed throw here would only be noise on an ended
   * response. Fail-closed is preserved another way: on a write outage the writer
   * trips `guard.ai_audit_write_failed` (observable) and the row it could not write
   * is a detectable `seq` gap that `tenant:ai:audit:verify` reports. So the sink's
   * throw is swallowed, never the guard.
   */
  async #auditSafe(event: AiGatewayAuditEvent): Promise<void> {
    try {
      await this.#auditSpan(event.outcome, () => this.#audit().append(event))
    } catch {
      /* guard.ai_audit_write_failed tripped by the writer; the seq gap remains */
    }
  }

  /**
   * The audit-write phase. It gets its own span because it is the one phase that
   * can fail the request for a reason having nothing to do with the model: the
   * intent row is fail-closed, so a slow backoffice write is a slow AI request,
   * and without a span that shows up as unexplained latency between phases.
   */
  #auditSpan<T>(outcome: string, write: () => T | Promise<T>): Promise<T> {
    // The sink's `append` may be synchronous (the no-op sink is), so the thunk is
    // adapted rather than required to be async.
    return this.#span(AI_SPAN.auditWrite, { outcome }, async () => write())
  }

  async #retrievalAuditSafe(event: AiRetrievalAuditEvent): Promise<void> {
    try {
      await this.#retrievalAudit().append(event)
    } catch {
      /* guard.ai_audit_write_failed tripped by the writer; the seq gap remains */
    }
  }

  /**
   * The document-ACL preflight: resolve the per-user retrieval scope
   * BEFORE the rate limiter and any cost, so a RAG request refused by the ACL (or
   * the fail-closed default) spends nothing, matching /ai/retrieve. Returns
   * `undefined` when there is no `retrieve` ask (plain chat). A `retrieve` ask with
   * no retrieval service (embeddings unconfigured) is a 400; a denied ACL is a 403
   * `retrieval_denied`, audited `failed_preflight` and rethrown so the caller can
   * fail the request before the stream (and before the rate-limit hit) commits.
   */
  async #retrievePreflight(
    ctx: HttpContext,
    tenant: TenantModelContract,
    body: ChatBody,
    ai: AiConfig | undefined,
    principalHash: PrincipalMac | null
  ): Promise<RetrievalScope | undefined> {
    if (!body.retrieve) return undefined
    if (!this.deps.retrieval) {
      throw new AIException(
        'invalid_request',
        'retrieval requested but embeddings are not configured'
      )
    }
    try {
      // The RAG query embed is a remote egress too: enforce residency before it,
      // audited as a preflight failure if refused.
      await enforceEmbeddingResidency(
        hostSeamScopeFor(ctx),
        tenant,
        ai,
        await this.deps.policyEngine?.forRequest(ctx, tenant)
      )
      return await resolveRetrievalScope(ctx, tenant, ai)
    } catch (error) {
      await this.#retrievalAuditSafe({
        tenantId: tenant.id,
        actorHash: principalHash,
        model: null,
        matchCount: 0,
        tokens: 0,
        outcome: 'failed_preflight',
        reason: error instanceof AIException ? error.aiCode : 'error',
        occurredAt: new Date().toISOString(),
        latencyMs: null,
      })
      throw error
    }
  }

  /**
   * Apply the retrieval to the messages, AFTER the rate limiter so the
   * metered query embed is rate-gated. Runs the embed + scoped search under the
   * ALREADY-resolved `scope`, folds the fenced matches into the messages as
   * untrusted user-role DATA bounded to keep the assembled prompt within
   * `maxPromptChars`, and attributes the retrieval op (non-PII). Without a
   * `retrieve` ask (scope `undefined`) the messages pass through unchanged. Any
   * retrieval failure is audited `failed_preflight` and rethrown.
   */
  async #applyRetrieval(
    ctx: HttpContext,
    tenant: TenantModelContract,
    body: ChatBody,
    ai: AiConfig | undefined,
    principalHash: PrincipalMac | null,
    scope: RetrievalScope | undefined,
    signal: AbortSignal
  ): Promise<{ messages: AIMessage[]; provenance: RetrievedProvenance[] }> {
    if (!body.retrieve || scope === undefined || !this.deps.retrieval) {
      return { messages: body.messages, provenance: [] }
    }
    const retrieval = this.deps.retrieval

    const retrievalBase = { tenantId: tenant.id, actorHash: principalHash }
    // The RAG query embed is a remote egress of its own, so it gets its own durable
    // intent row before it runs. Fail-closed for the same reason the chat one is: a
    // crash between the embed call and the settled write would otherwise leave the
    // spend with no record.
    await this.#retrievalAudit().append({
      ...retrievalBase,
      model: null,
      matchCount: 0,
      tokens: 0,
      outcome: 'intent',
      reason: null,
      occurredAt: new Date().toISOString(),
      latencyMs: null,
    })

    const startedAt = Date.now()
    let matches: readonly VectorMatch[]
    try {
      const limit = resolveRetrievalLimit(body.retrieve.limit, ai?.retrieval)
      const result = await retrieval.retrieve(
        tenant,
        { query: body.retrieve.query, limit, scope },
        signal
      )
      // R2. NARROWED, and on this path the shipped value was `''` rather than a client string,
      // because the chat RAG call passes no model at all. Same defect in the other spelling: an
      // ACL that authorized nothing, audited as a completed search against a model nobody ran.
      await this.#retrievalAuditSafe({
        ...retrievalBase,
        model: result.dialed ? result.model : null,
        matchCount: result.matches.length,
        tokens: result.dialed ? result.tokens : 0,
        outcome: 'completed',
        reason: null,
        occurredAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      })
      matches = result.matches
    } catch (error) {
      await this.#retrievalAuditSafe({
        ...retrievalBase,
        model: null,
        matchCount: 0,
        tokens: 0,
        outcome: 'failed_preflight',
        reason: error instanceof AIException ? error.aiCode : 'error',
        occurredAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      })
      throw error
    }

    // Assemble the fenced block AFTER the retrieval audit, so a scanRetrieved block
    // verdict is a chat-level failure (audited once by the caller), not a second
    // retrieval-audit row. `fenceStats` counts fence-token forgeries the structural
    // boundary neutralized (the guard event already fired tenant-less inside the
    // builder); surface the dedicated per-tenant structural counter when any did.
    const fenceStats: FenceNeutralizationStats = { neutralized: 0 }
    const { messages, blockText } = injectRetrievedContext(body.messages, matches, ai, fenceStats)
    if (fenceStats.neutralized > 0) {
      try {
        this.deps.emitMetric?.(tenant.id, AI_INJECTION_STRUCTURAL_METRIC, fenceStats.neutralized)
      } catch {
        /* metrics are best-effort */
      }
    }
    // scanRetrieved (opt-in): run the host classifier over the assembled retrieval
    // block as `origin: 'retrieved'`. A block throws injection_detected here, which
    // the caller's 6a wrapper turns into a failed_preflight before the reserve.
    if (blockText !== null && ai?.injection?.scanRetrieved) {
      await enforceInjectionClassifier(
        ctx,
        tenant,
        ai.injection,
        [{ text: blockText, origin: 'retrieved' }],
        this.deps.emitMetric
      )
    }
    return { messages, provenance: provenanceOf(matches) }
  }

  /**
   * The similarity tier: serve this ask with the answer to a NEARBY one, or come back
   * with the vector so the answer this request is about to produce can be remembered.
   *
   * Three properties are worth stating because each of them is a decision rather than
   * an accident.
   *
   * IT NEVER FAILS THE REQUEST. Every way this can go wrong resolves to "no near hit":
   * a deployment with no embeddings wired, a residency posture that refuses to ship the
   * question to a remote embedder, an embedding circuit that is open, a budget that
   * refuses the embed, a Redis blip on the index. The alternative would be a chat
   * refused because an OPTIMISATION could not run, which no host asked for by turning a
   * cache on. Nothing is swallowed silently either: the metered embed reports its own
   * failures through `ai_retrieval_errors` and the provider circuit, and a residency
   * refusal emits its own guard on the way past, so an operator watching the signals
   * that already exist sees a tier that has stopped working.
   *
   * THE RESIDENCY GATE IS OBEYED BY NOT EMBEDDING, which is worth being precise about
   * because "swallow the refusal and carry on" is usually how a gate gets bypassed. The
   * gate's verdict is about shipping this tenant's text to a remote embedding backend;
   * honouring it means the text is not shipped, and that is exactly what skipping does.
   * The chat completion's own egress is governed separately, by `enforceChatResidency`,
   * which has already run by here.
   *
   * A HIT IS STILL A DISCLOSURE, and it is audited as one under its own outcome. The
   * distance that admitted it is not recorded on the row: the ceiling is a tenant-level
   * number the operator chose and can read out of their own config, and the row is a
   * record of what was served rather than of the arithmetic that chose it.
   */
  async #nearReplay(
    ctx: HttpContext,
    tenant: TenantModelContract,
    ai: AiConfig | undefined,
    plan: Extract<SemanticCachePlan, { kind: 'exact+similarity' }>,
    options: {
      readonly body: ChatBody
      readonly principalHash: PrincipalMac | null
      readonly signal: AbortSignal
    }
  ): Promise<{
    readonly served: boolean
    readonly outcome: SemanticCacheOutcome
    readonly remember: { readonly model: string; readonly vector: readonly number[] } | null
  }> {
    // R3. THIS METHOD EMITS NOTHING AND RETURNS ITS VERDICT AS DATA, which is the half that makes
    // the partition one expression at the call site rather than a promise kept in two files. The
    // shipped form had a `miss` closure called from five early returns and the near-hit emitted
    // inline, so "exactly once per request" was a property of this method's control flow and the
    // caller's predicate agreeing, and they did not agree.
    //
    // THE `retrieval === undefined` ARM IS GONE AND THE COMPILER DELETED IT. `plan.retrieval` is a
    // required member of the arm this parameter is narrowed to, so there is no absence to guard.
    // That arm was the second half of the double count: its own docblock called it "unreachable
    // while `willTrySimilarity` gates the call site on the same fact", and the call site gated four
    // other facts, so with a ceiling configured and no embedding backend it fired on every
    // shareable request while the exact tier reported a miss of its own.
    const retrieval = plan.retrieval
    const missed = { served: false, outcome: 'miss' as const }

    let embedded: Awaited<ReturnType<typeof retrieval.embedQuery>>
    try {
      await enforceEmbeddingResidency(
        hostSeamScopeFor(ctx),
        tenant,
        ai,
        await this.deps.policyEngine?.forRequest(ctx, tenant)
      )
      // The ONE dial, and it is somebody else's: the same metered ceremony the RAG query
      // embed runs through, so this path grows no second circuit, no second cost gate and
      // no second pair of reservations to keep in step with those.
      embedded = await retrieval.embedQuery(tenant, { query: plan.askText }, options.signal)
    } catch {
      return { ...missed, remember: null }
    }

    const remember = { model: embedded.model, vector: embedded.vector } as const
    const vector = new Float32Array(embedded.vector)
    const entries = await this.deps.idempotency.readSemanticIndex(tenant.id)
    const neighbour = nearestNeighbour({
      vector,
      model: embedded.model,
      bucket: plan.bucket,
      entries,
      maxDistance: plan.ceiling,
    })
    if (neighbour === null) {
      return { ...missed, remember }
    }

    // The neighbour's answer is addressed by the neighbour's OWN MAC, in the shared
    // keyspace, which is the same address the exact tier would have used had this caller
    // worded the question that way. Both arguments are that MAC on purpose: the stored
    // entry's operation check then compares the entry against the ask it was written
    // for, so an index row pointing at an answer to something else is a miss rather than
    // a disclosure.
    let cached: CachedSseResponse | null
    try {
      cached = await this.deps.idempotency.lookup(
        semanticCacheScope({ tenantId: tenant.id, operationMac: neighbour.mac }),
        neighbour.mac,
        { op: 'chat', kind: 'sse' }
      )
    } catch {
      // Including the 422 a key-reuse conflict raises. On the exact tier that conflict is
      // the client's own key being misused and it must be reported; here the address came
      // from this package's own index, so it is a stale row and not the caller's problem.
      return { ...missed, remember }
    }
    if (cached === null) {
      return { ...missed, remember }
    }

    this.#replay(ctx, cached, ctx.request.header('last-event-id'))
    await this.#auditSafe({
      tenantId: tenant.id,
      principalHash: options.principalHash,
      provider: null,
      model: options.body.model ?? null,
      outcome: 'near_replay',
      reason: null,
      tokensSettled: cached.result.tokensSettled,
      fragments: cached.result.fragments,
      idempotentReplay: true,
      occurredAt: new Date().toISOString(),
      modelVersion: null,
      latencyMs: null,
      // NOT zero, unlike the two replays above, and the difference is real money. Those
      // reach the provider for nothing; this one paid for an embedding call to find the
      // answer it served. Recording zero would put a spend the vendor billed outside the
      // reconciliation, on an append-only row. What the embed cost is settled inside the
      // retrieval service against the same rails, so it is already counted there; what
      // this row states is that the COMPLETION cost nothing.
      estimatedCostMicros: ai?.cost ? 0 : null,
      actualCostMicros: ai?.cost ? 0 : null,
    })
    return { served: true, outcome: 'near_hit', remember: null }
  }

  /**
   * Re-write a cached response verbatim: same frames, same ids, zero cost.
   * When the retry carries a `Last-Event-ID` (an SSE client reconnecting after
   * a partial receipt, with its library re-sending the same Idempotency-Key),
   * frames the client already processed are skipped, honoring the SSE resume
   * contract instead of double-delivering them.
   */
  #replay(ctx: HttpContext, cached: CachedSseResponse, lastEventId: string | undefined): void {
    const res = ctx.response.response
    res.setHeader('X-Ai-Idempotent-Replay', '1')
    // Re-emit the minted session: a client whose turn-1 dropped
    // after the mint learns its session on replay instead of re-minting an empty one.
    if (cached.sessionToken) res.setHeader('X-Ai-Session', cached.sessionToken)
    httpStreamTarget(ctx).flushHeaders()
    const cursor = parseReplayCursor(lastEventId)
    try {
      for (const frame of cached.frames) {
        if (cursor !== null) {
          const id = parseFrameId(frame)
          if (id !== null && id <= cursor) continue
        }
        res.write(frame)
      }
    } catch {
      // The client vanished mid-replay; there is nothing to settle or undo.
    }
    this.#finishSse(ctx, { outcome: 'completed' })
  }

  /**
   * Persist the completed exchange to conversation memory. Stores the
   * request's last `user` turn (its actual question, not an injected memory or
   * retrieval block) paired with the reconstructed assistant answer. Skips when
   * there is no user turn or the answer is empty; `append` itself is best-effort,
   * so this never throws into an already-sent response.
   */
  async #persistMemory(
    tenantId: string,
    storageKey: string,
    body: ChatBody,
    frames: readonly string[],
    snapshotAt?: number
  ): Promise<void> {
    const memory = this.deps.memory
    if (!memory) return
    const user = lastUserContent(body.messages)
    if (user === null) return
    const assistant = reconstructAssistantText(frames)
    if (assistant.length === 0) return
    await memory.append(tenantId, storageKey, { user, assistant }, snapshotAt)
  }

  /**
   * Terminal `done` frame + end of the raw response. Deliberately id-less so
   * it never advances the client's Last-Event-ID resume cursor, and identical
   * between a live stream and a replay. Socket errors are swallowed: past the
   * commit point the stream result is already accounted.
   */
  #finishSse(ctx: HttpContext, payload: { outcome: string; reason?: string }): void {
    const res = ctx.response.response
    try {
      res.write(`event: done\ndata: ${JSON.stringify(payload)}\n\n`)
    } catch {
      /* socket already gone */
    }
    try {
      res.end()
    } catch {
      /* socket already gone */
    }
  }
}

/**
 * The provider-health circuit key for a chat provider: its name plus its credential
 * fingerprint, falling back to the name when the adapter exposes none (the same fallback
 * the per-key rate limiter uses, so the two rails bucket identically).
 */
function circuitKeyFor(provider: AIProviderContract): ProviderCircuitKey {
  return { provider: provider.name, keyFingerprint: provider.keyFingerprint ?? provider.name }
}

/** The client's resume cursor, or null when absent or non-numeric (replay everything). */
function parseReplayCursor(lastEventId: string | undefined): number | null {
  if (lastEventId === undefined) return null
  const n = Number.parseInt(lastEventId, 10)
  return Number.isInteger(n) && n >= 0 ? n : null
}

/** The numeric id a cached SSE frame was stamped with, or null (never skip it). */
function parseFrameId(frame: string): number | null {
  const match = /^id: (\d+)\n/.exec(frame)
  if (!match) return null
  const n = Number.parseInt(match[1]!, 10)
  return Number.isInteger(n) ? n : null
}

/**
 * Characters of the ASSEMBLED prompt: the client's turns plus whatever retrieval and
 * memory folded in. The cost gate prices this rather than the raw body, because the two
 * differ by exactly the RAG block and the replayed history, which is to say by the part
 * that makes an expensive request expensive.
 */
function assembledPromptChars(messages: readonly AIMessage[]): number {
  return messages.reduce((total, message) => total + message.content.length, 0)
}

/** The per-request output cap: the request's ask, clamped by the config ceiling. */
function resolveWorstCase(requested: number | undefined, ai: AiConfig | undefined): number {
  const ceiling = ai?.maxTokens ?? DEFAULT_AI_MAX_TOKENS
  return requested === undefined ? ceiling : Math.min(requested, ceiling)
}

/**
 * The per-tenant in-flight admission cap for a tool loop: the config
 * value clamped to the hard ceiling, defaulting when unset or malformed. Matches
 * the clamp discipline the loop/executor apply to their own bounds, and is only
 * ever consumed here (the liveness watcher receives an already-validated cap).
 */
function resolveMaxConcurrent(toolsConfig: AIToolsConfig): number {
  const value = toolsConfig.maxConcurrentPerTenant
  if (value === undefined || !Number.isInteger(value) || value < 1) {
    return Math.min(
      DEFAULT_MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT,
      MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT
    )
  }
  return Math.min(value, MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT)
}

/**
 * The memory block's effective budget: its configured turn cap, and a char cap
 * that is the smaller of `config.ai.memory.maxChars` and what remains of
 * `maxPromptChars` after the ALREADY-assembled messages (the current turn plus
 * any retrieval block). Injecting memory last, within this remainder, keeps the
 * assembled prompt inside `maxPromptChars`; retrieval keeps priority.
 */
function resolveMemoryBudget(
  messages: AIMessage[],
  ai: AiConfig | undefined
): { maxTurns: number; maxChars: number } {
  const maxPromptChars = ai?.maxPromptChars ?? DEFAULT_AI_MAX_PROMPT_CHARS
  const assembled = messages.reduce((total, message) => total + message.content.length, 0)
  const remaining = Math.max(0, maxPromptChars - assembled)
  const configured = ai?.memory?.maxChars ?? DEFAULT_MEMORY_MAX_CHARS
  return {
    maxTurns: ai?.memory?.maxTurns ?? DEFAULT_MEMORY_MAX_TURNS,
    maxChars: Math.min(configured, remaining),
  }
}

/** The content of the last `user`-role message, or null when there is none to remember. */
function lastUserContent(messages: AIMessage[]): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i]!
    if (message.role === 'user') return message.content
  }
  return null
}

/**
 * Fold retrieved matches into the messages as a fenced, bounded, user-role DATA
 * block, inserted right before the final message (the user's question)
 * so the model reads the context adjacent to the ask. The block's character
 * budget is what remains of `maxPromptChars` after the existing messages, capped
 * by `maxContextChars`, so the ASSEMBLED prompt can never exceed `maxPromptChars`
 * (the pre-retrieval bound was checked in parseChatBody). When nothing fits (no
 * matches, or no budget), the messages pass through unchanged.
 */
function injectRetrievedContext(
  messages: AIMessage[],
  matches: readonly VectorMatch[],
  ai: AiConfig | undefined,
  stats?: FenceNeutralizationStats
): { messages: AIMessage[]; blockText: string | null } {
  const maxPromptChars = ai?.maxPromptChars ?? DEFAULT_AI_MAX_PROMPT_CHARS
  const retrieval = ai?.retrieval
  const maxItems = retrieval?.maxContextItems ?? DEFAULT_MAX_CONTEXT_ITEMS
  const existingChars = messages.reduce((total, message) => total + message.content.length, 0)
  const budget = Math.max(0, maxPromptChars - existingChars)
  const maxChars = Math.min(retrieval?.maxContextChars ?? DEFAULT_MAX_CONTEXT_CHARS, budget)

  const block = buildRetrievalContext(matches, { maxItems, maxChars }, stats)
  if (!block) return { messages, blockText: null }
  const withBlock =
    messages.length === 0
      ? [block]
      : [...messages.slice(0, -1), block, messages[messages.length - 1]!]
  return { messages: withBlock, blockText: block.content }
}

/** Map every `user`-role turn to a classifiable input (`origin: 'user'`). */
function userTurnInputs(messages: AIMessage[]): InjectionInput[] {
  return messages
    .filter((message) => message.role === 'user')
    .map((message) => ({ text: message.content, origin: 'user' }))
}

/**
 * Bind the parsed chat body to an operation descriptor, so a cached response can
 * only replay for the ask that produced it.
 *
 * Every client-supplied field of {@link ChatBody} is covered here except
 * `sessionId`, which is already MACed into the entry KEY as part of the sharing
 * scope. `ai_operation_descriptor_total.spec.ts` asserts exactly that, so adding
 * a body field and forgetting this function is a red build rather than a quietly
 * reopened defect.
 *
 * `maxTokens` is the RESOLVED cap rather than the raw ask: two requests asking
 * for 5000 and 9000 tokens against a ceiling of 1024 are the same operation and
 * should share one answer, whereas 100 and 500 are not.
 */
function describeChat(body: ChatBody, worstCase: number): AiOperationDescriptor {
  return {
    op: 'chat',
    model: body.model,
    maxTokens: worstCase,
    messages: body.messages.map((message) => ({ role: message.role, content: message.content })),
    retrieve: body.retrieve
      ? JSON.stringify([body.retrieve.query, body.retrieve.limit ?? null])
      : undefined,
    // None of the three is reachable from a chat body: the chat parser accepts
    // string content only, so a picture reaches a provider through the extraction
    // surface; a chat forces no schema; and chat is deliberately not on the gate
    // chain, so it has no `select` stage for a declared task to route. Stated rather
    // than omitted, because the descriptor is total on purpose and "this operation
    // has none" is an answer.
    schema: undefined,
    images: [],
    task: undefined,
  }
}

/** The principal an idempotent replay may be shared with, or null for none. */
function resolvePrincipal(ctx: HttpContext, ai: AiConfig | undefined): string | null {
  const raw = ai?.resolvePrincipal
    ? ai.resolvePrincipal(ctx)
    : (ctx as { auth?: { user?: { id?: unknown } } }).auth?.user?.id
  if (raw === null || raw === undefined) return null
  const principal = String(raw)
  return principal.length > 0 ? principal : null
}

const MESSAGE_ROLES: ReadonlySet<string> = new Set(['system', 'user', 'assistant'])
const SESSION_ID_MAX_LENGTH = 200

function invalid(message: string): never {
  throw new AIException('invalid_request', message)
}

/**
 * Validate the chat body shape and bounds before any reservation or provider
 * call. Messages are required and non-empty; the combined content length is
 * bounded by `maxPromptChars`; the tunables must be well-typed. Error
 * messages name the field, never echo content.
 *
 * Tool-calling front door: `role` is checked against `MESSAGE_ROLES`
 * (`system|user|assistant`) and `content` must be a non-empty string, and only
 * those two keys are read. So a client can never submit an `assistant.toolCalls`
 * turn or a `role: 'tool'` result: every tool turn is server-authored mid-loop,
 * which structurally closes the forged-tool-result / confused-deputy surface here
 * rather than relying on a downstream check.
 */
function parseChatBody(raw: unknown, ai: AiConfig | undefined): ChatBody {
  if (typeof raw !== 'object' || raw === null) {
    invalid('the chat body must be a JSON object with a messages array')
  }
  const body = raw as Record<string, unknown>

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    invalid('messages must be a non-empty array')
  }
  let promptChars = 0
  const messages: AIMessage[] = body.messages.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null) {
      invalid(`messages[${index}] must be an object`)
    }
    const { role, content } = entry as Record<string, unknown>
    if (typeof role !== 'string' || !MESSAGE_ROLES.has(role)) {
      invalid(`messages[${index}].role must be one of system, user, assistant`)
    }
    if (typeof content !== 'string' || content.length === 0) {
      invalid(`messages[${index}].content must be a non-empty string`)
    }
    promptChars += content.length
    return aiMessage({ role: role as AIMessage['role'], content })
  })

  const maxPromptChars = ai?.maxPromptChars ?? DEFAULT_AI_MAX_PROMPT_CHARS
  if (promptChars > maxPromptChars) {
    invalid(`the combined messages content exceeds maxPromptChars (${maxPromptChars})`)
  }

  // X5. ONE RULE, FOUR SURFACES, and the length is the half that was missing: this read
  // `body.model.length === 0` and nothing else, so an oversized name passed every parser
  // and was truncated into the append-only trail by `boundAuditStrings`. The row then says,
  // for ever, that the request asked for a model it did not ask for. Fail-closed here
  // because the caller is still there to be told; fail-open at the writer because a row that
  // does not survive is the worse defect.
  const modelRejection = callerModelRejection(body.model)
  if (modelRejection !== undefined) invalid(modelRejection)
  if (
    body.maxTokens !== undefined &&
    (typeof body.maxTokens !== 'number' || !Number.isInteger(body.maxTokens) || body.maxTokens <= 0)
  ) {
    invalid('maxTokens, when set, must be a positive integer')
  }
  if (
    body.sessionId !== undefined &&
    (typeof body.sessionId !== 'string' ||
      body.sessionId.length === 0 ||
      body.sessionId.length > SESSION_ID_MAX_LENGTH)
  ) {
    invalid(`sessionId, when set, must be a string of 1 to ${SESSION_ID_MAX_LENGTH} chars`)
  }

  let retrieve: ChatBody['retrieve']
  if (body.retrieve !== undefined) {
    if (typeof body.retrieve !== 'object' || body.retrieve === null) {
      invalid('retrieve, when set, must be an object { query, limit? }')
    }
    const r = body.retrieve as Record<string, unknown>
    if (typeof r.query !== 'string' || r.query.length === 0) {
      invalid('retrieve.query must be a non-empty string')
    }
    const maxQueryChars = ai?.retrieval?.maxQueryChars ?? DEFAULT_MAX_QUERY_CHARS
    if (r.query.length > maxQueryChars) {
      invalid(`retrieve.query must be at most ${maxQueryChars} characters`)
    }
    if (
      r.limit !== undefined &&
      (typeof r.limit !== 'number' || !Number.isInteger(r.limit) || r.limit <= 0)
    ) {
      invalid('retrieve.limit, when set, must be a positive integer')
    }
    retrieve = { query: r.query, limit: r.limit as number | undefined }
  }

  return {
    messages,
    model: body.model as string | undefined,
    maxTokens: body.maxTokens as number | undefined,
    sessionId: body.sessionId as string | undefined,
    retrieve,
  }
}
