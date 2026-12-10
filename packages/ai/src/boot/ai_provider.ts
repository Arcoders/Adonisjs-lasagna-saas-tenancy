import type { ApplicationService } from '@adonisjs/core/types'
import { HttpContext } from '@adonisjs/core/http'
import {
  definePlugin,
  permission,
  schedule,
  LASAGNA_PLUGIN_API_VERSION,
} from '@adonisjs-lasagna/sol/plugin'
import { resolveLucidDb } from '@adonisjs-lasagna/sol/sdk'
import { AuditLogDestinationRegistry, AuditLogService } from '@adonisjs-lasagna/sol/audit'
import {
  breaker,
  ResilienceService,
  tracer,
  queue,
  cacheFor,
} from '@adonisjs-lasagna/sol/observability'
import { ComplianceReportService } from '@adonisjs-lasagna/compliance'
import { DoctorService, pgvectorExtensionCheck } from '@adonisjs-lasagna/sol/health'
import {
  ExtensionTimeoutError,
  HookRegistry,
  consumeRateLimit,
  executeExtension,
} from '@adonisjs-lasagna/sol/sdk'
import { MetricsService } from '@adonisjs-lasagna/metrics'
// MTR-05. This used to import `QuotaService` and resolve it from the container by its
// class, which made the engine's package a hard import of this one: an absent engine was a
// module that could not be loaded rather than a posture anybody had declared, and
// `02-boundary.md` refuses exactly that arrangement one layer up. The capability requirement
// is sol's, it declares `fail-closed`, and the overload for that posture answers
// `MeteringRail` with no `undefined` in it, so none of the three sites below writes a check
// it could not take.
import { requireCapability } from '@adonisjs-lasagna/sol/plugin'
import { METERING_CAPABILITY } from '@adonisjs-lasagna/sol/metering'
import { getActiveDriver, provisionVectorExtension } from '@adonisjs-lasagna/sol/isolation'
import { TenantDeleted, IsthmusGuardTripped } from '@adonisjs-lasagna/sol/events'
import { TenantAnonymized } from '@adonisjs-lasagna/compliance'
import type { AuditLogEntry } from '@adonisjs-lasagna/sol/audit'
import { randomUUID } from 'node:crypto'
import { safeFetch } from '@adonisjs-lasagna/sol/egress'
import { tenancy } from '@adonisjs-lasagna/sol'
import { writeSecret, readSecret, SECRET_CLASS } from '@adonisjs-lasagna/sol/secrets'
import { decryptWithAppKey } from '@adonisjs-lasagna/sol/secrets'
import { clearSatelliteMetrics, registerSatelliteMetrics } from '@adonisjs-lasagna/sol/health'
import { assertAiConfig, failAiConfig } from '../config/validate_config.js'
import type { AiConfig, MultitenancyConfigWithAi } from '../config/define_config.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import {
  AI_PURGE_LEASE_RENEW_INTERVAL_MS,
  AI_AUDIT_VERIFY_JITTER_MS,
  AI_AUDIT_PRINCIPAL_MAC_KEY_ENV,
  AI_AUDIT_VERIFY_JOB_NAME,
  AI_PURGE_LEASE_TTL_MS,
  AI_EMBEDDINGS_DEK_CATEGORY,
  AI_MEMORY_DEK_CATEGORY,
  AI_MEMORY_DEK_UNAVAILABLE_METRIC,
  DEFAULT_AI_MEMORY_ENCRYPTION,
  DEFAULT_AI_PROVIDER,
  DEFAULT_AI_RESILIENCE_COMPANION_POLICY,
  DEFAULT_EMBEDDING_DIM,
  aiCompanionBusMetric,
} from '../config/constants.js'
import AIProviderRegistry from '../egress/ai_provider_registry.js'
import ProviderCircuit, { resolveProviderCircuitSettings } from '../egress/provider_circuit.js'
import EmbeddingProviderRegistry from '../egress/embedding_provider_registry.js'
import AiRateLimiter, { resolveAiRateLimitPolicies } from '../cost/ai_rate_limiter.js'
import VectorStoreService, {
  type VectorDb,
  type VectorStoreDeps,
} from '../retrieval/vector_store_service.js'
import EmbeddingIngestionService from '../retrieval/embedding_ingestion_service.js'
import AiIngestionQueue, { type TenantQueueRail } from '../async/ingestion_queue.js'
import RetrievalService from '../retrieval/retrieval_service.js'
import AiAuditWriter, { type AuditDb } from '../audit/ai_audit_writer.js'
import AiAuditReader from '../audit/ai_audit_reader.js'
import AiAuditReplicator from '../audit/ai_audit_replicator.js'
import {
  tenantsByStanding,
  unprotectedRows,
  worstReplicationStanding,
} from '../audit/audit_replication.js'
import AiAuditAnomalyWatcher, {
  wireAiAuditAnomalyWatcher,
} from '../audit/ai_audit_anomaly_watcher.js'
import { AI_AUDIT_ANCHOR_TIMEOUT_MS } from '../config/constants.js'
import type { AIAnomalySummary } from '../config/define_config.js'
import AiActionLedger, { type ActionLedgerDb } from '../tools/action_ledger.js'
import AiExtractionFeedback, {
  type ExtractionFeedbackDb,
} from '../extraction/extraction_feedback.js'
import { deriveAiToolConfirmationMacKey } from '../tools/tool_confirmation.js'
import {
  PgChatAuditSink,
  PgCompanionAuditSink,
  PgEmbeddingAuditSink,
  PgExtractionAuditSink,
  PgRetrievalAuditSink,
  PgToolAuditSink,
} from '../audit/audit_sinks.js'
import AIException from '../runtime/ai_exception.js'
import { companionPubSub } from '../runtime/redis_seam.js'
import StreamExtensionService from '../stream/stream_extension.js'
import TenantLivenessWatcher, { wireAiTenantLiveness } from '../access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  type AiIdempotencyStore,
} from '../async/idempotency.js'
import { bentoIdempotencyStore } from '../async/idempotency_store.js'

/**
 * The tenant id the shared-tier probe asks under, and the reason it is a constant rather than a
 * tenant.
 *
 * `hasSharedTier` answers a fact about THIS PROCESS, the presence of the cache peer, and the answer
 * is the same for every tenant. It takes a tenant id anyway because the kernel's handle is per
 * tenant and validates its id, so inventing one here is cheaper than widening that guard or giving
 * the kernel a second door. It is never used to address a key: the probe reads no value and writes
 * none. It satisfies the kernel's identifier rule, which admits letters, digits, hyphen and
 * underscore, and it is deliberately not a UUID so that it cannot be mistaken for a tenant in a log.
 */
const SHARED_TIER_PROBE_TENANT = 'ai-shared-tier-probe'
import ConversationMemoryService, {
  deriveMemoryMacKey,
  type ConversationMemoryDeps,
} from '../chat/conversation_memory_service.js'
import AiComplianceService, { PURGE_LOCK_KEY_PREFIX } from '../compliance/ai_compliance_service.js'
import { createAiPurgeLeaseSeam } from '../compliance/purge_lease.js'
import AiCompanionBus from '../companion/companion_bus.js'
import AiCompanionLimiter from '../companion/companion_limiter.js'
import AiCompanionSessionStore from '../companion/companion_session.js'
import { companionUserMac, deriveAiCompanionMacKey } from '../companion/companion_token.js'
import {
  AI_PRINCIPAL_HASH_VERSION,
  auditPrincipalMac,
  installAiPrincipalMacKeyring,
} from '../audit/audit_seam.js'
import ToolExecutorService from '../tools/tool_executor.js'
import {
  aiAuditReplicationControl,
  aiDataResidencyControl,
  aiEmbeddingRetentionControl,
  aiRightToErasureControl,
} from '../compliance/ai_compliance_controls.js'
import {
  readAuditDestinations,
  readReplicationStanding,
  type DestinationReading,
  type ReplicationReading,
} from '../compliance/readings.js'
import { aiComplianceCheck } from '../diagnostics/ai_compliance_check.js'
import { aiCompliancePolicyCheck } from '../diagnostics/ai_compliance_policy_check.js'
import AiPolicyEngine, { policyDigestOf } from '../compliance/policy_engine.js'
import { generateComplianceControls } from '../compliance/generated_controls.js'
import { aiMembershipGateCheck } from '../diagnostics/ai_membership_gate_check.js'
import { aiPurgeAttributionCheck } from '../diagnostics/ai_purge_attribution_check.js'
import { aiIdempotencySharedTierCheck } from '../diagnostics/ai_idempotency_shared_tier_check.js'
import { aiCompanionCheck } from '../diagnostics/ai_companion_check.js'
import { aiBudgetCheck, assertAiTokensBudgetOrAbort } from '../diagnostics/ai_budget_check.js'
import {
  aiCostBudgetCheck,
  assertAiCostBudgetOrAbort,
} from '../diagnostics/ai_cost_budget_check.js'
import {
  aiRetrievalGateCheck,
  aiRetrievalGatePosture,
} from '../diagnostics/ai_retrieval_gate_check.js'
import { aiAuditCheck } from '../diagnostics/ai_audit_check.js'
import { aiEndpointCheck } from '../diagnostics/ai_endpoint_check.js'
import {
  aiEmbeddingBindingCheck,
  type BindingProbeClient,
} from '../diagnostics/ai_embedding_binding_check.js'
import { aiInjectionCheck } from '../diagnostics/ai_injection_check.js'
import { aiMemoryCheck } from '../diagnostics/ai_memory_check.js'
import { aiModelSunsetCheck } from '../diagnostics/ai_model_sunset_check.js'
import { aiProviderCircuitCheck } from '../diagnostics/ai_provider_circuit_check.js'
import { aiSemanticCacheCheck } from '../diagnostics/ai_semantic_cache_check.js'
import { aiImageMetadataCheck } from '../diagnostics/ai_image_metadata_check.js'
import { aiToolsCheck, aiToolsPosture } from '../diagnostics/ai_tools_check.js'
import { setAiGuardMetricSink } from '../guards/ai_guard_audit.js'
import {
  AI_METRICS_SATELLITE,
  aiMetricFamilies,
  bridgeAiMetrics,
  type AiReplicationReading,
} from '../guards/ai_metric_counters.js'
import ClaudeProvider from '../egress/providers/claude_provider.js'
import { aiProviderDeps, type AIProviderDeps } from '../egress/providers/base_provider.js'
import { DeepSeekProvider, KimiProvider } from '../egress/providers/openai_compatible_provider.js'
import type { AIProviderContract } from '../config/ai_provider_contract.js'

/**
 * Provider for `@adonisjs-lasagna/ai`, built with the {@link definePlugin} facade.
 * Register it in the host's `adonisrc.ts` alongside the core `MultitenancyProvider`
 * (the configure hook does this for you via `registerSatelliteInRcFile`).
 *
 * It obeys the platform rules: core is resolved through `app.container.make`, never
 * `new`-ed, and the dependency only goes satellite to core. The facade wires the
 * ABI backstops (Satellite ABI + plugin-API contract) inside its own `boot()`, so
 * this file declares only what AI does:
 *  - `bind` binds the provider registry, the streaming spine, the vector store,
 *    the audit writer + sinks, memory, idempotency, rate limiter, and the
 *    compliance orchestrator (this is `register()`).
 *  - `boot` validates the `ai` config block eagerly, registers the built-in
 *    providers, and registers the doctor/compliance posture checks + the pgvector
 *    provisioning hook.
 *  - `ready` subscribes the liveness + auto-purge emitter handlers and installs
 *    the guard metric sink (the emitter is fully wired only in ready()).
 *  - `shutdown` tears those subscriptions + the metric sink back down.
 *
 * The emitter-teardown handles live in provider-lifetime module variables below;
 * AdonisJS constructs exactly one provider per app, so they are equivalent to the
 * instance fields the raw provider used, shared between `ready` and `shutdown`.
 */
let teardownLiveness: (() => void) | undefined
let offTenantDeleted: (() => void) | undefined
let offTenantAnonymized: (() => void) | undefined
let offAnomalyWatcher: (() => void) | undefined

export default definePlugin({
  name: 'ai',
  packageName: '@adonisjs-lasagna/ai',
  // Mirrors package.json#lasagnaSatellite.satelliteApi.
  satelliteApi: 1,
  // THE LITERAL AND NOT THE IMPORTED CONST, which is the opposite of what it looks like.
  // `check-abi-boot-assertion.mjs` reads this integer out of the source and holds it against
  // `package.json#lasagnaSatellite.pluginApiVersion`, because a satellite can declare one number in
  // code and another in the manifest, and then `configure` gates the INSTALL from the manifest while
  // the provider gates the BOOT from the literal: the same satellite refused by one reader and
  // admitted by the other. `LASAGNA_PLUGIN_API_VERSION` makes the code side track the kernel
  // automatically, which sounds stronger and is weaker: it is the half that cannot drift, so the
  // manifest drifts alone and nothing compares them. The other three satellites write the integer.
  pluginApiVersion: 1,

  /**
   * PLT-02 MADE THIS SECTION LOAD BEARING AND THIS SATELLITE HAD NOTHING IN IT.
   *
   * `scheduler` is a registration permission as of sol's wave 5: `definePlugin`'s dispatcher refuses
   * a `schedule` entry from a plugin that never declared it. This package declares a `schedules`
   * section and declared NO permissions at all, in neither the spec nor
   * `package.json#lasagnaSatellite.permissions`, so the refusal was armed for the first host to set
   * `ai.audit.verify.schedule`: the section returns an empty array without that config, which is why
   * nothing here had noticed. It is the first thing PLT-02 found and it is the measurement that the
   * invariant is not inert.
   *
   * It is mirrored in the manifest, which is what the operator consents to at install and what
   * `check-plugin-permissions.mjs` holds this list against in both directions.
   */
  permissions: [permission.scheduler()],

  /**
   * The scheduled chain verify, which is `config.ai.audit.verify.schedule` finally being READ.
   *
   * The field shipped declared, boot-validated and documented, and nothing in this package
   * looked at it: `providers/ai_provider.ts` had no scheduler wiring at all, so a host that set
   * a cron string got a validated value and no cron. It is the fifth of the five dead
   * consumption paths A2 names and the one a host would trust most, because setting it is how
   * somebody believes a cron is watching their chain.
   *
   * Declared rather than registered imperatively, so it goes through the same tenant fan-out,
   * the same jitter and the same active-status filter as every other per-tenant schedule in
   * this workspace. Absent config declares NOTHING: the recommended path stays host-owned,
   * `node ace tenant:ai:audit:verify --json || alert`, which is zero new code and an exit code a
   * cron can read.
   */
  schedules(app) {
    const cron =
      app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai?.audit?.verify?.schedule
    if (typeof cron !== 'string' || cron.trim().length === 0) return []
    return [
      schedule({
        name: 'ai_audit_verify',
        job: AI_AUDIT_VERIFY_JOB_NAME,
        cron,
        // Spread the fan-out: ten thousand tenants all re-walking their chains in the same
        // second is a self-inflicted outage on the database the chain lives in.
        jitterMs: AI_AUDIT_VERIFY_JITTER_MS,
        // A missed tick self-heals on the next one, which is what `reconciling` means: the
        // verify reads and reports, and the anchor it writes only ever moves forward.
        deliveryGuarantee: 'reconciling',
      }),
    ]
  },

  bind(app) {
    // Stateful, Map-backed: resolved via container.make, never new-ed ad hoc.
    app.container.singleton(AIProviderRegistry, () => new AIProviderRegistry())
    // The embedding-provider override registry: a host registers its
    // own embedding provider (offline mock / local dev) and it supersedes the
    // configured default. Resolved at make-time by the ingestion/retrieval
    // singletons, so a late (boot-time) host registration always wins.
    app.container.singleton(EmbeddingProviderRegistry, () => new EmbeddingProviderRegistry())
    // Live stream abort handles per tenant. Stateful and cross-request,
    // so it is a container singleton like the registry.
    app.container.singleton(TenantLivenessWatcher, () => new TenantLivenessWatcher())
    // The provider-health circuit. Map-backed and cross-request, so it is a container
    // singleton for the same reason the registries are: one shared view of which
    // credentials are sick, not one per request. Settings are read at make time, which
    // is after boot has validated them.
    app.container.singleton(ProviderCircuit, async (resolver) => {
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const metrics = await resolver.make(MetricsService)
      return new ProviderCircuit({
        settings: resolveProviderCircuitSettings(ai?.providerCircuit),
        emitMetric: aiMetricSink(metrics),
      })
    })
    // The regulation-as-data policy engine. Bound unconditionally (it is inert
    // without config.ai.compliance) and stateful only through the compiled profile
    // index, so it is a container singleton like every other cross-request service.
    // The bounded runner is injected here rather than imported in the engine, keeping
    // that module free of the eager core barrel like the rest of the request path.
    app.container.singleton(AiPolicyEngine, () => {
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      if (!ai?.compliance) {
        throw new AIException(
          'config_missing',
          'config.ai.compliance is required to use the regulatory policy engine'
        )
      }
      return new AiPolicyEngine({
        compliance: ai.compliance,
        runExtension: executeExtension,
        isTimeoutError: (error) => error instanceof ExtensionTimeoutError,
      })
    })
    // Idempotent replay over the kernel's per-tenant cache namespace. The
    // /services value import stays in THIS file (the eager-redis rule); the
    // gateway module only sees the narrow injected store seam.
    app.container.singleton(AiIdempotencyService, () => {
      // CTR-09's and CTR-10's doors, and none of the four is a bare `get`/`set`. A read names its
      // mode, so a caller cannot be vague about whether a local answer will do, and a miss is
      // `{hit: false}` rather than `undefined`; a fail-closed write names the tier that took it,
      // which is what a `Promise<void>` could not. `'shared-only'` and `writeShared` landed in the
      // kernel on 2026-11-20 with this literal's `getShared` and `setShared` as their one entrant in
      // the workspace, so if it ever stops entering them, CTR-09's and CTR-10's guard fields have
      // the member deleted rather than tagged.
      //
      // THE ADAPTER ITSELF IS NO LONGER HERE, and that is D9-I1's third ordering constraint rather
      // than a tidy-up: an anonymous literal inside this closure is unobtainable by any spec, so
      // the rail's fault-injection mutant could not run the real adapter at all. What stays in this
      // file is the one thing that has to, the eager `cacheFor` value import, handed over as the
      // namespace resolver.
      const store: AiIdempotencyStore = bentoIdempotencyStore(cacheFor)
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const resilience = new ResilienceService()
      return new AiIdempotencyService({
        store,
        macKey: deriveAiIdempotencyMacKey(requireAppKey()),
        ttlMs: ai?.idempotencyTtlMs,
        runResilient: (opts) => resilience.run(opts),
        resiliencePolicy: ai?.resilience?.idempotency?.policy,
        acknowledgeSinglePodIdempotency: ai?.acknowledgeSinglePodIdempotency,
      })
    })
    // The per-key request rate limiter (the denial-of-wallet threat). Its redis-backed consumer is
    // built HERE (the one sanctioned toucher of the eager core barrel); the
    // gateway sees only the injected AiRateLimiter. Redis is resolved through the
    // app container's `'redis'` binding (the same RedisManager singleton
    // `@adonisjs/redis/services/main` returns), so the satellite adds no direct
    // redis dependency and shares the host's single connection manager.
    app.container.singleton(AiRateLimiter, () => {
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const getRedis = () => app.container.make('redis')
      const resilience = new ResilienceService()
      return new AiRateLimiter({
        consume: (args) => consumeRateLimit({ getRedis, ...args }),
        // Every operation's policy from one resolver, which is P1. It used to pass `policy:
        // ai?.rateLimit` alone, one optional window shared by every op, and that is what left the
        // companion handoff with no bound a host could set: `handoffPerMinute` was resolved and
        // clamped and reached no policy, so the route fell back to the disabled limiter.
        policies: resolveAiRateLimitPolicies(ai),
        runResilient: (opts) => resilience.run(opts),
        resiliencePolicy: ai?.resilience?.rateLimit?.policy,
      })
    })
    // Conversation memory. Encrypted at rest through the kernel's
    // fail-closed, domain-separated secret seam (writeSecret/readSecret bound to
    // the 'aiConversationMemory' class), stored as an atomic Redis LIST via the
    // same `'redis'` binding the rate limiter uses. The enc_v2 write/read pass in
    // as narrow injected deps so the gateway module never value-imports core; the
    // OLD_APP_KEY grace read (dual-key rotation) is wired only when that env is
    // set. Metrics + a metadata-only warn make a persist/decrypt failure observable.
    app.container.singleton(ConversationMemoryService, async (resolver) => {
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const metrics = await resolver.make(MetricsService)
      const logger = await resolver.make('logger')
      const resilience = new ResilienceService()
      // The encrypt/decrypt seams are chosen by config.ai.memory.encryption. The
      // session MAC key stays APP_KEY-derived in BOTH modes (it binds a session token to
      // the principal; it is not the at-rest blob key).
      const encryptionSeams = await buildMemoryEncryptionSeams(app, ai, metrics)
      return new ConversationMemoryService({
        getRedis: () => app.container.make('redis'),
        runResilient: (opts) => resilience.run(opts),
        resiliencePolicy: ai?.resilience?.memory?.policy,
        macKey: deriveMemoryMacKey(requireAppKey()),
        ...encryptionSeams,
        config: ai?.memory,
        metric: aiMetricSink(metrics),
        warn: (message) => logger.warn(message),
      })
    })
    // The companion device session, all three parts of it. They share the host's
    // one Redis connection through the same `'redis'` binding the rate limiter and
    // conversation memory use, so the satellite adds no connection of its own.
    //
    // The BUS in particular has to be a container singleton rather than a per-request
    // object, and that is not a style preference. It holds the process-wide refcount
    // of who is listening to which channel: one instance per stream would each think
    // it was the only listener, and the first stream to end would unsubscribe a
    // channel the others were still using.
    app.container.singleton(AiCompanionBus, async (resolver) => {
      const metrics = await resolver.make(MetricsService)
      const emit = aiMetricSink(metrics)
      return new AiCompanionBus({
        // The `.connection()` hop, and the bus cannot be built without it: its `redis`
        // wants a branded `CompanionRedis` and this mint is the only producer. Binding
        // the manager here is what made `ai_companion_bus_total` report `lost` on every
        // subscription, because the manager's `subscribe` is arity 2 and drops the
        // landing callbacks the bus passes as its third argument.
        redis: async () => companionPubSub(await app.container.make('redis')),
        emitMetric: (tenantId, outcome) => emit(tenantId, aiCompanionBusMetric(outcome), 1),
      })
    })
    app.container.singleton(AiCompanionSessionStore, () => {
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const resilience = new ResilienceService()
      return new AiCompanionSessionStore({
        redis: () => app.container.make('redis'),
        // Fail-closed by default, which costs nothing here: the whole feature is
        // Redis-resident, so a fail-open branch would pretend to serve a session
        // whose entire state is gone. The fallback is never reached under that
        // policy and is written as a throw rather than a value, so a host that
        // switches to fail-open gets a typed refusal instead of a silent empty.
        runResilient: (opts) =>
          resilience.run({
            ...opts,
            policy: ai?.resilience?.companion?.policy ?? DEFAULT_AI_RESILIENCE_COMPANION_POLICY,
            fallback: () => {
              throw new AIException(
                'companion_unavailable',
                'The companion session store is not answering.'
              )
            },
          }),
      })
    })
    app.container.singleton(AiCompanionLimiter, () => {
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const resilience = new ResilienceService()
      return new AiCompanionLimiter({
        redis: () => app.container.make('redis'),
        // The cap reads the SAME Redis under the SAME policy as the store above, and
        // it is wired here rather than left bare so one outage cannot answer two
        // different ways: a 503 the client is told to retry when the phone posts, and
        // a 500 when the desktop attaches a second later.
        runResilient: (opts) =>
          resilience.run({
            ...opts,
            policy: ai?.resilience?.companion?.policy ?? DEFAULT_AI_RESILIENCE_COMPANION_POLICY,
            fallback: () => {
              throw new AIException(
                'companion_unavailable',
                'The companion stream cap cannot be read.'
              )
            },
          }),
      })
    })
    // The streaming integrator resolves its quota seam from the container, never
    // new-ing it (the platform rule). Its breaker is no longer a seam to resolve:
    // wave 6 made sol's breaker a const instance, so the binding is the import.
    app.container.singleton(StreamExtensionService, async (resolver) => {
      const quota = await requireCapability(METERING_CAPABILITY)
      const circuit = await resolver.make(ProviderCircuit)
      const metrics = await resolver.make(MetricsService)
      return new StreamExtensionService({
        quota,
        breaker,
        circuit,
        runExtension: executeExtension,
        isTimeoutError: (error) => error instanceof ExtensionTimeoutError,
        emitMetric: aiMetricSink(metrics),
        // WITHDRAWN BY THE CARRY, and the reason is a closed vocabulary rather than an oversight.
        // The frozen line sent every AI span to the kernel tracer, which took a free string. Today
        // `tracer.withSpan` takes a `SolTraceChannel`, and that union is three KERNEL channels:
        // `tenancy.http.resolve`, `tenancy.run` and `extension.execute`. Every name in the AI's own
        // AI_SPAN taxonomy is outside it, so there is no channel to pass that would not be a lie
        // about which subsystem the span belongs to. sol publishes `registerSatelliteMetrics` for
        // the metrics half and nothing of that shape for traces, so the asymmetry is the finding.
        // The seam stays optional and unset, so the spans are absent rather than misfiled, and the
        // day sol takes a satellite trace channel this is one line.
      })
    })
    // The per-tenant vector store. It resolves placement from the active
    // driver and runs raw SQL on the tenant connection, so it takes the driver,
    // the Lucid db (via the `'lucid.db'` container alias, like `'redis'`, so no
    // direct lucid dependency), and the active tenancy scope id (the satellite
    // ContextSeal that raw SQL bypasses). Stateful only through the db: a singleton.
    app.container.singleton(VectorStoreService, async () => {
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const encryptContent = ai?.embedding?.encryptContent === true
      const encryptMetadata = ai?.embedding?.encryptMetadata === true
      // Wire the content-at-rest seal/open seams ONLY when the host opted in and
      // the crypto peer is present (boot already asserted it). The store stays
      // crypto-primitive-free; with the flags off it binds/reads plaintext exactly as before.
      let sealContent: VectorStoreDeps['sealContent']
      let openContent: VectorStoreDeps['openContent']
      let emitMetric: VectorStoreDeps['emitMetric']
      if (encryptContent || encryptMetadata) {
        const cipher = await resolveAiFieldCipher(app)
        if (!cipher) {
          failAiConfig(
            '[ai] config.ai.embedding.encryptContent/encryptMetadata need the crypto satellite, and this release does not carry it, so no version of it can be installed. Drop the setting and the embeddings bind in plaintext, which is the default; the store must never fall back to plaintext behind a host that asked for a cipher.'
          )
        }
        const metrics = await app.container.make(MetricsService)
        sealContent = (tenantId, plain) =>
          cipher.seal(tenantId, tenantId, AI_EMBEDDINGS_DEK_CATEGORY, plain)
        openContent = (tenantId, ciph) =>
          cipher.open(tenantId, tenantId, AI_EMBEDDINGS_DEK_CATEGORY, ciph)
        emitMetric = aiMetricSink(metrics)
      }
      return new VectorStoreService({
        getDriver: () => getActiveDriver(),
        getDb: async () => (await resolveLucidDb(app)) as unknown as VectorDb,
        activeScopeTenantId: () => tenancy.currentId(),
        dimension: ai?.embedding?.dimension ?? DEFAULT_EMBEDDING_DIM,
        purgeStatementTimeoutMs: ai?.purgeStatementTimeoutMs,
        encryptContent,
        encryptMetadata,
        sealContent,
        openContent,
        emitMetric,
      })
    })
    // The ingestion orchestrator. It injects the store, the kernel quota
    // (reserve/settle/release/getLimit), the SSRF-pinned fetch, and the integer
    // metric sink; the embedding provider is built from `config.ai.embedding`.
    app.container.singleton(EmbeddingIngestionService, async (resolver) => {
      const store = await resolver.make(VectorStoreService)
      const quota = await requireCapability(METERING_CAPABILITY)
      const metrics = await resolver.make(MetricsService)
      const aiCfg = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const embedding = aiCfg?.embedding
      if (!embedding) {
        throw new AIException(
          'config_missing',
          'config.ai.embedding is required to use the vector store'
        )
      }
      return new EmbeddingIngestionService({
        store,
        provider: (await resolver.make(EmbeddingProviderRegistry)).resolve(
          embedding,
          aiCfg?.selfHosted?.origins
        ),
        quota,
        circuit: await resolver.make(ProviderCircuit),
        // Deliberately the bare pinned fetch, with no self-hosted origins passed.
        // This one fetches the DOCUMENT a caller asked us to ingest, so the URL
        // comes off a request and is exactly the attacker-influenced destination
        // the pin exists for. The operator's declaration covers the model
        // endpoint they run, and must not become a way to aim ingestion at their
        // own internal network.
        fetch: safeFetch,
        emitMetric: aiMetricSink(metrics),
        config: embedding,
        aiConfig: aiCfg,
      })
    })
    // The async ingestion offload's queue seam. The binding is inert until something
    // resolves it, and only the route builder does, only when the host turned the
    // offload on: the controller reads an ABSENT seam as "the offload is not
    // available here", which is the posture that cannot silently run an ingest
    // inline after a 202 already promised a job id.
    app.container.singleton(AiIngestionQueue, async () => {
      return new AiIngestionQueue({
        queue: queue as unknown as TenantQueueRail,
      })
    })
    // The retrieval (RAG read) orchestrator. Same store + quota +
    // embedding provider as ingestion (so the query vector matches the corpus);
    // a read writes no rows, so it takes no `getLimit`. Bound as a singleton
    // like the ingestion service; the /retrieve and RAG-into-chat paths resolve
    // it via container.make.
    app.container.singleton(RetrievalService, async (resolver) => {
      const store = await resolver.make(VectorStoreService)
      const quota = await requireCapability(METERING_CAPABILITY)
      const metrics = await resolver.make(MetricsService)
      const aiCfg = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const embedding = aiCfg?.embedding
      if (!embedding) {
        throw new AIException('config_missing', 'config.ai.embedding is required to use retrieval')
      }
      return new RetrievalService({
        store,
        provider: (await resolver.make(EmbeddingProviderRegistry)).resolve(
          embedding,
          aiCfg?.selfHosted?.origins
        ),
        quota,
        circuit: await resolver.make(ProviderCircuit),
        emitMetric: aiMetricSink(metrics),
        config: embedding,
        aiConfig: aiCfg,
      })
    })
    // The append-only AI audit. On by default; a host opts out with
    // config.ai.audit.enabled = false. The writer resolves the shared backoffice
    // connection (via the `'lucid.db'` alias, like the vector store) + the active
    // tenancy scope (the ContextSeal raw SQL bypasses); the three sinks map the
    // frozen choke-point events onto it. Singletons, stateful only through the db.
    // The two tenant-keyed stores this package owns in the SHARED backoffice
    // schema. Both are registered UNCONDITIONALLY, and that is a correction: the
    // action ledger used to be registered only when audit was on, because the tool
    // executor is its only reader. But it is not its only reader any more — the
    // GDPR purge deletes from both, and a purge must work on a deployment that
    // turned audit off. Registering a singleton is lazy, so a deployment that
    // never uses action tools pays nothing for having it available.
    //
    // They matter together for a second reason: `backoffice` is shared and is NOT
    // dropped by `tenant:purge-expired`, so a row keyed by `tenant_id` here
    // outlives the tenant exactly the way a Redis key does.
    app.container.singleton(AiActionLedger, () => {
      const { connectionName, schemaName } = backofficeWiring(app)
      return new AiActionLedger({
        getDb: async () => (await resolveLucidDb(app)) as unknown as ActionLedgerDb,
        connectionName,
        schemaName,
        activeScopeTenantId: () => tenancy.currentId(),
      })
    })
    app.container.singleton(AiExtractionFeedback, () => {
      const { connectionName, schemaName } = backofficeWiring(app)
      return new AiExtractionFeedback({
        getDb: async () => (await resolveLucidDb(app)) as unknown as ExtractionFeedbackDb,
        connectionName,
        schemaName,
        activeScopeTenantId: () => tenancy.currentId(),
      })
    })
    const audit = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai?.audit
    if (audit?.enabled !== false) {
      app.container.singleton(AiAuditWriter, () => {
        const { connectionName, schemaName } = backofficeWiring(app)
        return new AiAuditWriter({
          getDb: async () => (await resolveLucidDb(app)) as unknown as AuditDb,
          connectionName,
          schemaName,
          activeScopeTenantId: () => tenancy.currentId(),
          // External anchoring: reuse the kernel audit destination registry
          // the operator already configures, so kernel + AI audit share one
          // SIEM/WORM stream. Best-effort, after the canonical commit.
          getDestinations: () => app.container.make(AuditLogDestinationRegistry),
          runExtension: executeExtension,
        })
      })
      app.container.singleton(
        PgChatAuditSink,
        async (resolver) =>
          new PgChatAuditSink(await resolver.make(AiAuditWriter), readPolicyDigest)
      )
      app.container.singleton(
        PgEmbeddingAuditSink,
        async (resolver) =>
          new PgEmbeddingAuditSink(await resolver.make(AiAuditWriter), readPolicyDigest)
      )
      app.container.singleton(
        PgRetrievalAuditSink,
        async (resolver) =>
          new PgRetrievalAuditSink(await resolver.make(AiAuditWriter), readPolicyDigest)
      )
      app.container.singleton(
        PgExtractionAuditSink,
        async (resolver) =>
          new PgExtractionAuditSink(await resolver.make(AiAuditWriter), readPolicyDigest)
      )
      // The tool-execution audit sink. Registered here so it resolves
      // when the tool loop is wired live; it maps `op: 'tool'` rows onto
      // the same fail-closed, hash-chained writer as chat / embed / retrieval.
      app.container.singleton(
        PgToolAuditSink,
        async (resolver) =>
          new PgToolAuditSink(await resolver.make(AiAuditWriter), readPolicyDigest)
      )
      // The companion handoff's three rows. The same writer as everything else,
      // because the point of the trail is that one query answers across operations:
      // without a row, "my scan never arrived" has no answer at all once the Redis
      // TTL has passed.
      app.container.singleton(
        PgCompanionAuditSink,
        async (resolver) =>
          new PgCompanionAuditSink(await resolver.make(AiAuditWriter), readPolicyDigest)
      )
      // The read/query + export side of the audit trail. SELECT-only
      // over the chain table, plus the additive checkpoint table; the SAME injected
      // tenancy deps as the writer, so it inherits the qualified-table + re-assert
      // discipline. Consumed by the admin-gated ai_audit_controller and the export/
      // archive commands. Registered only when audit is on (there is nothing to read otherwise).
      app.container.singleton(AiAuditReader, () => {
        const { connectionName, schemaName } = backofficeWiring(app)
        return new AiAuditReader({
          getDb: async () => (await resolveLucidDb(app)) as unknown as AuditDb,
          connectionName,
          schemaName,
          activeScopeTenantId: () => tenancy.currentId(),
        })
      })
      // Off-site audit replication. Bound unconditionally and inert without a
      // configured sink: the command resolves it in order to REPORT that nothing is
      // wired, which is the message an operator who scheduled the cron early needs to
      // see. The sink is read per resolution rather than captured at boot, so a host
      // that swaps destinations does not have to restart to be believed.
      app.container.singleton(AiAuditReplicator, async (resolver) => {
        const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
        return new AiAuditReplicator({
          reader: await resolver.make(AiAuditReader),
          sink: ai?.audit?.replication?.sink,
        })
      })
      // The anomaly watcher: sliding-window guard-trip velocity. A
      // container singleton (stateful, cross-request), subscribed to the
      // IsthmusGuardTripped bus in ready(). Fail-open: onAnomaly if the host wired one,
      // else fan the summary to the host audit destinations (the SIEM anchor path).
      app.container.singleton(AiAuditAnomalyWatcher, async (resolver) => {
        const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
        const metrics = await resolver.make(MetricsService)
        const anomalyCfg = ai?.audit?.anomaly
        const onAnomaly = ai?.audit?.onAnomaly
        return new AiAuditAnomalyWatcher({
          ...(anomalyCfg?.windowMs !== undefined ? { windowMs: anomalyCfg.windowMs } : {}),
          ...(anomalyCfg?.threshold !== undefined ? { threshold: anomalyCfg.threshold } : {}),
          emitMetric: aiMetricSink(metrics),
          ...(onAnomaly ? { onAnomaly } : { fanOut: (summary) => anchorAnomaly(app, summary) }),
        })
      })
    }
    // The tool executor. Stateful only through its injected seams: the
    // SAME tenancy pair the vector store / audit writer take (`tenancy.run` /
    // `tenancy.currentId`), so it is a container singleton resolved via
    // container.make, never new-ed ad hoc. It reads config.ai.tools at execution
    // time (per-request bounds), meters the per-outcome / latency integer metrics,
    // and writes one best-effort op:'tool' audit row per call when audit is on
    // (a disabled-audit host never registers PgToolAuditSink, so pass none). The
    // chat controller resolves it lazily, only when config.ai.tools is present,
    // and drives it through `forRequest`.
    app.container.singleton(ToolExecutorService, async (resolver) => {
      const metrics = await resolver.make(MetricsService)
      const auditOn =
        app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai?.audit?.enabled !== false
      // Action-tool confirmation machinery is wired ONLY when audit is on:
      // an action's intent must be durably recorded before it runs, so with audit off
      // the fail-closed intent write would degrade to a no-op and an action must not be
      // able to run at all. With these two undefined every action refuses
      // `tool_action_unavailable` (503), and a read tool is unaffected either way.
      return new ToolExecutorService({
        // LIF-02 to LIF-04 made the door declare what it admits, and a tool round is request-path
        // work: a tenant that is suspended or half-provisioned has no business running a tool, so
        // this admits `serve` alone rather than borrowing the operational set below.
        runScoped: (tenant, fn) =>
          tenancy.run(tenant, { entry: 'request', accepts: ['serve'] }, fn),
        activeScopeTenantId: () => tenancy.currentId(),
        getToolsConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai?.tools,
        toolAudit: auditOn ? await resolver.make(PgToolAuditSink) : undefined,
        emitMetric: aiMetricSink(metrics),
        confirmationMacKey: auditOn ? deriveAiToolConfirmationMacKey(requireAppKey()) : undefined,
        actionLedger: auditOn ? await resolver.make(AiActionLedger) : undefined,
      })
    })
    // The compliance orchestrator. Composes the purge seams (memory + companion
    // sessions + vector + idempotency epoch) into GDPR-grade erasure, records the
    // admin action via the KERNEL audit best-effort, and runs vector work inside
    // `tenancy.run` so the raw-SQL ContextSeal actively protects. Stateful only
    // through its injected seams: a container singleton.
    app.container.singleton(AiComplianceService, async (resolver) => {
      const ai = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
      const memory = await resolver.make(ConversationMemoryService)
      const vectorStore = await resolver.make(VectorStoreService)
      const idempotency = await resolver.make(AiIdempotencyService)
      const companionStore = await resolver.make(AiCompanionSessionStore)
      const metrics = await resolver.make(MetricsService)
      const logger = await resolver.make('logger')
      const auditEnabled = ai?.audit?.enabled !== false
      return new AiComplianceService({
        memory,
        vectorStore,
        idempotency,
        // The MAC key is derived here, per call, rather than captured when the
        // singleton is built. A purge run after an APP_KEY rotation then matches
        // records written under the new key without waiting for a restart. The
        // sessions written under the PREVIOUS key are still reached, by their
        // rotation-proof `principalHash`, which is why the store matches on both.
        companion: {
          purgeTenant: (tenantId) => companionStore.purgeTenant({ tenantId }),
          purgeUser: (tenantId, principal) =>
            companionStore.purgeUser({
              tenantId,
              owner: companionUserMac(
                deriveAiCompanionMacKey(requireAppKey()),
                tenantId,
                principal
              ),
              principalHash: auditPrincipalMac(tenantId, principal),
            }),
        },
        // The two backoffice-resident stores. Required deps rather than optional
        // ones, so the compiler names this site the day a third is added: the
        // ledger shipped a `purgeTenant` documented as "the purge seam" and went
        // its whole life with no caller, and every purge summary still said ok.
        feedback: await resolver.make(AiExtractionFeedback),
        actionLedger: await resolver.make(AiActionLedger),
        // Bind the tenant as the active scope so the vector ContextSeal protects.
        // A PURGE IS THE ONE PATH THAT MUST REACH A TENANT NOBODY SERVES, which is why this is the
        // operational set and the tool seam above is not. The seam is used by the `ai:purge` command
        // and by the `TenantDeleted` handler, so `job` is the entry word: sol's own
        // `uninstall_tenant` job declares exactly this pair. Every member is spelled out because
        // LIF-03's scan counts the sites that admit a refused tenant, and a set written as the whole
        // refusal vocabulary would make all of them one site in the count.
        runScoped: (tenant, fn) =>
          tenancy.run(
            tenant,
            {
              entry: 'job',
              accepts: [
                'serve',
                'suspended',
                'soft-deleted',
                'deleted-status',
                'provisioning',
                'failed',
                'unrecognised-status',
              ],
            },
            fn
          ),
        embeddingsEnabled: ai?.embedding !== undefined,
        getRedis: () => app.container.make('redis'),
        // The purge lease, built here so the service is handed a seam rather than making
        // its own Redis calls. It gates ONE thing, whether this run records the erasure,
        // and sits off the path to every delete.
        purgeLease: createAiPurgeLeaseSeam({
          getRedis: () => app.container.make('redis'),
          keyPrefix: PURGE_LOCK_KEY_PREFIX,
          // The bounds are read HERE and not inside the lease, because the module graph
          // declares `config -> compliance` and not the reverse. `boot/` imports both.
          ttlMs: AI_PURGE_LEASE_TTL_MS,
          renewIntervalMs: AI_PURGE_LEASE_RENEW_INTERVAL_MS,
          warn: (message) => logger.warn(message),
        }),
        // Best-effort kernel audit of the purge, alongside gdpr.anonymize / destroy.
        auditLog: async (options) => (await app.container.make(AuditLogService)).log(options),
        // Full AI-audit-chain verify only under --verify-chain, and only when audit is on.
        verifyAuditChain: auditEnabled
          ? async (tenantId) => (await app.container.make(AiAuditReader)).verifyChain(tenantId)
          : undefined,
        metric: aiMetricSink(metrics),
        warn: (message) => logger.warn(message),
      })
    })
  },

  async boot(app) {
    const config = app.config.get<MultitenancyConfigWithAi>('multitenancy')
    assertAiConfig(config?.ai)
    // BEFORE anything that can write an audit row, because the first row written under a
    // version whose key is absent is the one nobody can erase later.
    installPrincipalMacKey(config?.ai)
    await registerBuiltinProviders(app, config?.ai)

    // Keep the AI authorization posture visible: the same wording as the
    // mount-time warning, surfaced by `tenant:doctor` even before any route
    // file runs (the backup satellite's boot-time registration pattern).
    const doctor = await app.container.make(DoctorService)
    doctor.register(
      aiMembershipGateCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai)
    )
    // The same question one route over, because the companion handoff is the one AI
    // route with no principal on it and therefore the one the membership gate above
    // cannot speak for. Registered unconditionally; the check returns nothing at all
    // when the feature is off.
    doctor.register(
      aiCompanionCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai)
    )
    // Whether an erasure run on this deployment can be attributed to anybody. The purge
    // WARNS and proceeds when no operator can be named, by the user's decision, so the
    // posture has to be discoverable before somebody runs one rather than afterwards in
    // an audit. Registered unconditionally; it returns nothing when the OS user reads.
    doctor.register(
      aiPurgeAttributionCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai)
    )
    // Whether a durable idempotency write on this deployment can be told apart from a local one,
    // and whether an operator has accepted that it cannot. D9-I1 made that write fail-closed for
    // the first time, so the hatch that accepts the old behaviour must be visible rather than
    // buried in a config file. Registered unconditionally; it returns nothing unless the hatch is
    // set, which is the right state for every multi-pod host.
    doctor.register(
      aiIdempotencySharedTierCheck(
        () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
        // The same question the idempotency seam asks on every fail-closed write and read, asked
        // through the same adapter, so the check cannot drift from what the seam will actually see.
        // A tenant id is required by the kernel's handle and the answer is the same for every
        // tenant; the platform's own id is the one this process always has.
        () => bentoIdempotencyStore(cacheFor).hasSharedTier(SHARED_TIER_PROBE_TENANT)
      )
    )
    // Keep the cost-metering posture visible too: an unbudgeted aiTokens quota
    // leaves the endpoint unmetered (denial of wallet). The check reports the
    // live posture; the boot warning fires only for the genuinely-unbudgeted,
    // not-acknowledged, non-dynamic case (a static read cannot see a dynamic
    // per-tenant budget, so it must not hard-fail).
    doctor.register(aiBudgetCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy')))
    // And the currency half of the same question. Separate from ai_budget because the two
    // rails answer different things: aiTokens caps how much the model is asked to produce,
    // aiCostMicros caps what that is allowed to cost, and a host can budget one and forget
    // the other. This check also reports the per-request cap, which is the control that
    // keeps working when the quota itself is unbudgeted.
    doctor.register(
      aiCostBudgetCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy'))
    )
    // Keep the retrieval authorization posture visible too: with
    // embeddings configured but no per-user document ACL wired, retrieval is
    // fail-closed (refused) until the host wires retrievalFilter or acknowledges
    // the tenant-wide posture. The check always reports the live posture; the boot
    // warning fires only for the refused case (see aiRetrievalGatePosture).
    doctor.register(
      aiRetrievalGateCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai)
    )
    // Keep the audit posture visible: audit is fail-closed and on by
    // default, so an un-provisioned backoffice.ai_audit_logs table would 503 every
    // AI request at runtime. The ai_audit check probes the table (and the app
    // role) at diagnosis time; a config-only boot warning could not see the table.
    doctor.register(
      aiAuditCheck({
        getAiConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
        getDb: async () => (await resolveLucidDb(app)) as unknown as AuditDb,
        ...backofficeWiring(app),
      })
    )
    // Ask the configured model endpoints whether they are there. Deliberately NOT
    // part of verifyConfig: boot runs on every deploy and on every pod restart, and
    // a network probe there would take the application down for as long as a model
    // server takes to come back, which for a box loading weights is minutes. This is
    // an operator action instead, run when somebody is already asking what is wrong.
    doctor.register(
      aiEndpointCheck({
        getAiConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
        getProviders: async () => {
          const registry = await app.container.make(AIProviderRegistry)
          return registry
            .list()
            .map((name) => registry.get(name))
            .filter((provider): provider is AIProviderContract => provider !== undefined)
        },
      })
    )
    // Keep the conversation-memory posture visible: memory binds a
    // session to the resolved principal, so an enabled-but-no-principal memory is
    // inert (stateless). The check reports the live posture; it is info-only, so
    // there is no boot warning.
    doctor.register(
      aiMemoryCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai)
    )
    // Keep the input-injection posture visible (LLM01): info-only, reporting
    // whether a host semantic classifier is wired (defense-in-depth, never the
    // boundary), scanRetrieved, and the onError posture. No posture is a failure:
    // the structural boundary (fence neutralization + role separation) is always
    // the isolation control, so this never warns.
    doctor.register(
      aiInjectionCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai)
    )
    // Keep the tool-calling posture visible: with tools offered but
    // no per-tool authorizeTool ACL, tool calling is fail-closed (refused) until the
    // host wires the hook or acknowledges the tenant-wide posture; the check also
    // flags an enabled-but-inert action-tool flag. The check always reports the live
    // posture; the boot warning fires only for the refused case (see aiToolsPosture).
    doctor.register(
      aiToolsCheck(() => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai)
    )
    // Keep the provider-health posture visible: whether the breaker is on, whether
    // opt-in re-routing is widening where prompts may go, and which credential circuits
    // are open right now. Nothing else surfaces a process-local breaker between incidents.
    // The circuit is resolved once here rather than per run: it is the singleton whose
    // in-process state the check reports, and reading a different instance would report
    // an empty one.
    const providerCircuit = await app.container.make(ProviderCircuit)
    doctor.register(
      aiProviderCircuitCheck({
        getAiConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
        snapshot: () => providerCircuit.snapshot(),
      })
    )
    // W8. Registered unconditionally, like every check on this rail: one that only appears when a
    // catalog is configured cannot tell an operator that none is, and the check returns nothing
    // when there is no `models` block rather than being absent.
    doctor.register(
      aiModelSunsetCheck({
        getAiConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
      })
    )
    // B2 (D10-I2). Registered unconditionally for the reason the row above states, and that
    // reason binds harder here: `semanticCache` appeared in no file under `services/` before
    // this, so the one feature in this package that can hand a customer an answer computed for
    // somebody else had no line in `tenant:doctor` at all. A check that appeared only when the
    // block was present could not tell an operator the cache is off.
    doctor.register(
      aiSemanticCacheCheck({
        getAiConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
      })
    )
    // K3 (D12-I3). What happens to the EXIF, XMP and IPTC on an uploaded image before it reaches a
    // model vendor, which until this rail was reported by nothing anywhere: the only
    // EXIF-detecting code in the satellite lived inside a conformance checker a host had to choose
    // to run. It reports the POSTURE and not a count, for the reason its own docblock measures: the
    // count is process-local and this check runs in a CLI process.
    doctor.register(
      aiImageMetadataCheck({
        getAiConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
      })
    )
    // Contribute the AI families to the operator's Prometheus scrape. Registered
    // in boot() rather than ready() because the collector reads only process-local
    // state (the counters and this same circuit instance), so there is nothing to
    // wait for and a scrape that lands early gets real numbers rather than a gap.
    // Everything it returns is content-free and tenant-free by construction; core's
    // registry re-checks that at every scrape and counts anything it refuses.
    // The replication lag gauge reads a DATABASE fact, and a scrape must never wait on
    // Postgres: a collector that did would make /metrics fail exactly when the thing it
    // reports on is unhealthy, taking the operator's view of everything else with it.
    // So the scrape reads a cached READING and schedules the refresh for next time. The
    // staleness is bounded by one scrape interval, which is already this gauge's
    // resolution, and it costs no timer and no shutdown hook.
    //
    // K6 (D12-I6). THIS IS THE MINT, because this is the only place that holds both facts: whether
    // a destination is wired at all, which is `replicator.configured`, and whether a read
    // produced figures, which is this promise settling. The metric module had neither and
    // therefore could not tell them apart: it received numbers or `undefined`, and `undefined`
    // carried four different things while the family's help text named one.
    //
    // THE INITIAL READING IS `never_read` AND NOT `not_configured`, which is the honest answer and
    // the one the invariant calls a bonus rather than the goal: at the first scrape this process
    // genuinely has not read, and it does not yet know whether a sink is wired, because knowing
    // that means resolving the replicator. The cold-start empty scrape used to report the same
    // nothing an unwired deployment reports.
    let replication: AiReplicationReading = { state: 'unmeasured', reason: 'never_read' }
    let refreshing = false
    const refreshReplicationLag = () => {
      if (refreshing) return
      refreshing = true
      void app.container
        .make(AiAuditReplicator)
        .then((replicator) => (replicator.configured ? replicator.positions() : null))
        .then((positions) => {
          if (positions === null) {
            replication = { state: 'not_configured' }
            return
          }
          const byStanding = tenantsByStanding(positions)
          replication = {
            state: 'measured',
            worstLag: unprotectedRows(worstReplicationStanding(positions)),
            laggingTenants: byStanding.behind,
            tenantsAboveHead: byStanding.above_head,
          }
        })
        .catch(() => {
          // A FAILED REFRESH NOW REPLACES THE LAST READING RATHER THAN LEAVING IT STANDING, which
          // reverses the comment that used to sit here, and the reason the old posture existed is
          // the reason the new one is better. The fear was zeroing: a gauge dropping to 0 on a
          // database blip reads as "everything is replicated" at the moment least is known. The
          // third state is neither zero nor a stale number. The lag family goes ABSENT and the
          // sibling gauge says `state="read_failed"`, so what an operator sees is the failure
          // rather than a figure from before it, and a figure presented as current when the read
          // that would confirm it failed is the same conflation one level over. What is given up
          // is a stale-but-real number, and that is the trade taken.
          replication = { state: 'unmeasured', reason: 'read_failed' }
        })
        .finally(() => {
          refreshing = false
        })
    }
    registerSatelliteMetrics(AI_METRICS_SATELLITE, () => {
      refreshReplicationLag()
      return aiMetricFamilies({
        circuits: () => providerCircuit.snapshot(),
        replication: () => replication,
      })
    })
    // Keep the purge posture visible (read-only): Redis reachability for
    // memory/cache erasure + a keyPrefix note. It never bumps the epoch.
    doctor.register(
      aiComplianceCheck({
        getAiConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
        getRedis: () => app.container.make('redis'),
      })
    )
    // Register the AI compliance posture controls into the shared
    // ComplianceReportService, so `tenant:compliance:report` surfaces AI residency,
    // right-to-erasure, and the embeddings-survive-anonymize transparency.
    if (config?.ai) {
      const compliance = await app.container.make(ComplianceReportService)
      compliance.register(aiDataResidencyControl)
      compliance.register(aiRightToErasureControl)
      if (config.ai.embedding) compliance.register(aiEmbeddingRetentionControl)
      // The off-site posture, reading the live lag rather than the config alone: a
      // configured sink whose cron stopped firing is exactly the state a config-only
      // control would report as satisfied while the evidence quietly aged.
      compliance.register(
        aiAuditReplicationControl({
          readDestinations: () => readDestinationReading(app),
          readReplication: () => readReplicationReading(app),
        })
      )
      // The generated half of the matrix. One control per host-authored obligation,
      // its citation from the profile and its evidence from what this library can
      // attest to, so `tenant:compliance:report --framework=<anything>` works the day a
      // profile lands and the matrix cannot drift from what is enforced.
      if (config.ai.compliance) {
        const generated = generateComplianceControls({
          compliance: config.ai.compliance,
          // Resolved per report rather than captured at boot: a host may register a
          // destination in its own ready(), after this runs. Both are minted readings, so a
          // control that cites `audit.replication.offsite` is answered from a lookup rather
          // than from whatever the call site felt like writing.
          offsiteReplication: () => readDestinationReading(app),
          replication: () => readReplicationReading(app),
        })
        for (const control of generated) compliance.register(control)
      }
    }
    // Keep the regulatory-policy posture visible: a capability id that is deprecated in
    // a live profile, and an obligation whose in-force window has already closed. Both
    // are silent by nature. A closed window enforces nothing while still reading as
    // policy in the config file, and a deprecated id keeps working through its alias
    // right up until the major that removes it.
    if (config?.ai?.compliance) {
      doctor.register(
        aiCompliancePolicyCheck(
          () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai?.compliance
        )
      )
    }
    if (config?.ai) {
      // A host that selected tenant-dek memory or encrypted embeddings must have
      // the optional crypto peer installed, or boot fails CLOSED (never a silent fallback
      // to the fleet APP_KEY). A no-op for the default (app-key memory, plaintext embeddings).
      await assertCryptoPeerForAtRest(app, config.ai)
      // An unbudgeted, unacknowledged, non-dynamic aiTokens quota is now a
      // FAIL-CLOSED boot abort (it was a warning that scrolled past). The acknowledge
      // escape hatch and the info-only dynamic/operator-ceiling postures still let
      // boot proceed, because they never reach the 'warn' severity this asserts on.
      assertAiTokensBudgetOrAbort(config)
      // Same posture for the currency rail: wiring a price book and then leaving
      // aiCostMicros unbudgeted means every request is priced, recorded, and enforced
      // against nothing. Acknowledge it in writing or budget it.
      assertAiCostBudgetOrAbort(config)
      const retrievalPosture = aiRetrievalGatePosture(config.ai)
      if (retrievalPosture?.severity === 'warn') {
        const logger = await app.container.make('logger')
        logger.warn(`[ai] ${retrievalPosture.message}`)
      }
      const toolsPosture = aiToolsPosture(config.ai)
      if (toolsPosture?.severity === 'warn') {
        const logger = await app.container.make('logger')
        logger.warn(`[ai] ${toolsPosture.message}`)
      }
    }

    // The vector store is opt-in: only a host that configures embeddings
    // pays for the pgvector posture check and the per-tenant provisioning hook.
    if (config?.ai?.embedding) {
      // Surface where embeddings live + that the app role is not a superuser.
      doctor.register(pgvectorExtensionCheck)
      // And whether each tenant's table is actually BOUND to that tenant. A
      // tenant that missed the binding migration has every AI embedding call
      // refused, and one routed at somebody else's table reads nothing; neither
      // is visible from the application, so this is the only place it surfaces.
      doctor.register(
        aiEmbeddingBindingCheck({
          getAiConfig: () => app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai,
          // Resolved through the driver, exactly like the pgvector check: it is
          // the one thing that knows how to reach a tenant's placement under
          // whichever isolation shape is configured.
          connect: async (tenant) => {
            const driver = await getActiveDriver()
            // WAVE 6 MADE `connect` TAKE A SCOPE AND NOT A TENANT, and a satellite cannot mint one:
            // `admitTenantScope` is sol's own and unpublished. The published way in is `tenancy.run`,
            // so the scope is opened for the length of the connect and the client handed back. What
            // the probe then reads is CATALOG, `current_database()`, `current_schema()` and the
            // embeddings table's own constraints, so it reads no tenant ROW outside the scope the
            // connection was opened in. A probe that read rows would need this seam to take a
            // callback instead, which is a change to the check's own shape rather than to the carry.
            return await tenancy.run(
              tenant,
              {
                entry: 'command',
                accepts: [
                  'serve',
                  'suspended',
                  'soft-deleted',
                  'deleted-status',
                  'provisioning',
                  'failed',
                  'unrecognised-status',
                ],
              },
              async () => {
                const scope = tenancy.currentScope()
                if (scope === undefined) {
                  throw new Error(
                    '[ai] the embeddings binding probe opened no tenant scope, so it cannot reach a placement'
                  )
                }
                return (await driver.connect(scope, {
                  bypassSoftCap: true,
                })) as unknown as BindingProbeClient
              }
            )
          },
        })
      )
      // database-pg only: install pgvector in a NEW tenant's database at
      // provision time, BEFORE its separate `tenant:migrate` runs the embeddings
      // migration. Rides the existing after:provision hook (no core change); the
      // extension is created under the privileged provision connection, never the
      // app role. schema-pg / rowscope share one database, provisioned once via
      // `tenant:vector:provision`, so the hook no-ops for them.
      const hooks = await app.container.make(HookRegistry)
      hooks.after('provision', async ({ tenant }) => {
        const driver = await getActiveDriver()
        if (driver.name !== 'database-pg') return
        // provisionVectorExtension swallows a per-database CREATE EXTENSION
        // failure into a `failed` count (the install run continues), so pass a
        // logger and inspect the summary: a provision-time failure must not be
        // silent. It stays fail-closed downstream (the embeddings migration
        // hard-fails on the missing `vector` type and the pgvector doctor check
        // flags the tenant), but the operator should see it here, not only later.
        const logger = await app.container.make('logger')
        const summary = await provisionVectorExtension({
          tenantIds: [tenant.id],
          logger: {
            info: (m) => logger.info(`[ai] ${m}`),
            warning: (m) => logger.warn(`[ai] ${m}`),
          },
        })
        if (summary.failed > 0) {
          logger.error(
            `[ai] pgvector provisioning failed for new tenant ${tenant.id}; its embeddings migration ` +
              `will fail until the vector extension is installed (check the provision role's CREATE privilege).`
          )
        }
      })
    }
  },

  async ready(app) {
    // Emitter subscriptions belong in ready(), resolved via container.make:
    // the emitter service module is unassigned until the booted hooks run
    // (the kernel's documented wireResolutionCacheInvalidation regression).
    const emitter = await app.container.make('emitter')
    const watcher = await app.container.make(TenantLivenessWatcher)
    teardownLiveness = wireAiTenantLiveness(emitter, watcher)

    // Bridge tenantful guard trips to the per-tenant integer-metric rail.
    const metrics = await app.container.make(MetricsService)
    setAiGuardMetricSink(aiMetricSink(metrics))

    // Auto-purge: erase a tenant's Redis-resident AI data (cache epoch +
    // conversation memory) when core destroys or anonymizes it, reusing core's
    // own lifecycle events rather than a parallel flow. On destroy the schema is
    // already dropped (so no vector call); on anonymize embeddings are kept by
    // design. The handlers are NON-throwing (the core command has
    // already committed) and emit `guard.ai_auto_purge_failed` + a metric on
    // failure, so a silent GDPR erasure is impossible.
    if (app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai) {
      const compliance = await app.container.make(AiComplianceService)
      offTenantDeleted = emitter.on(TenantDeleted, async (event) => {
        await compliance.autoPurge(event.tenant, 'tenant_deleted')
      })
      offTenantAnonymized = emitter.on(TenantAnonymized, async (event) => {
        await compliance.autoPurge(event.tenant, 'tenant_anonymized')
      })
    }

    // Anomaly watcher: subscribe to the already-dispatched
    // IsthmusGuardTripped bus and count guard-trip velocity. Only when audit is on
    // (a disabled-audit host has no consumption pillar). Fail-open, off the request
    // path; torn down in shutdown().
    const aiCfg = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
    if (aiCfg && aiCfg.audit?.enabled !== false) {
      const anomalyWatcher = await app.container.make(AiAuditAnomalyWatcher)
      offAnomalyWatcher = wireAiAuditAnomalyWatcher(
        emitter,
        IsthmusGuardTripped,
        anomalyWatcher,
        () => Date.now()
      )
    }
  },

  async shutdown() {
    teardownLiveness?.()
    teardownLiveness = undefined
    offTenantDeleted?.()
    offTenantDeleted = undefined
    offTenantAnonymized?.()
    offTenantAnonymized = undefined
    offAnomalyWatcher?.()
    offAnomalyWatcher = undefined
    setAiGuardMetricSink(undefined)
    clearSatelliteMetrics(AI_METRICS_SATELLITE)
  },
})

/**
 * Fan an anomaly summary to the host audit destinations, reusing the
 * same anchor path the audit writer uses: map onto the kernel `AuditLogEntry` (the
 * first-class `ai` actor, action `ai:anomaly`, the content-free summary in metadata),
 * time-bounded and isolated per destination. Best-effort by construction: a throw
 * here is swallowed by the watcher's fail-open delivery wrapper.
 */
async function anchorAnomaly(app: ApplicationService, summary: AIAnomalySummary): Promise<void> {
  const registry = await app.container.make(AuditLogDestinationRegistry)
  const destinations = registry.list()
  if (destinations.length === 0) return
  const entry: AuditLogEntry = {
    id: randomUUID(),
    tenantId: summary.tenantId,
    actorType: 'ai',
    actorId: summary.principalHash,
    action: 'ai:anomaly',
    metadata: {
      guard: summary.guard,
      count: summary.count,
      windowMs: summary.windowMs,
      firstAt: summary.firstAt,
      lastAt: summary.lastAt,
    },
    ipAddress: null,
    createdAt: summary.lastAt,
  }
  await Promise.allSettled(
    destinations.map((dest) =>
      executeExtension(async (run) => run.complete(await dest.write(entry)), {
        label: `ai-anomaly:${dest.name}`,
        timeoutMs: AI_AUDIT_ANCHOR_TIMEOUT_MS,
      })
    )
  )
}

/**
 * Register the built-in providers that are allow-listed and configured. An
 * unconfigured provider is simply not registered, so it can never be silently
 * selected; a host registers custom / BYOK providers in its own provider.
 */
async function registerBuiltinProviders(
  app: ApplicationService,
  ai: AiConfig | undefined
): Promise<void> {
  if (!ai) return
  const registry = await app.container.make(AIProviderRegistry)
  const activeName = ai.defaultProvider ?? DEFAULT_AI_PROVIDER
  // Built once and shared: the self-hosted origins are a property of the
  // deployment, so every built-in provider dials on the same terms. Absent, this
  // returns the exact object every provider got before, so nothing about a
  // vendor-dialing deployment changes. Same helper a host calls for its own
  // provider, so there is one construction of these deps and not two.
  const deps: AIProviderDeps = aiProviderDeps(ai.selfHosted?.origins)
  for (const name of ai.allowedProviders) {
    const provider = buildBuiltinProvider(name, ai, deps)
    if (provider) registry.register(provider, { activate: provider.name === activeName })
  }
}

/**
 * The shared backoffice connection + schema the AI audit writer and the ai_audit
 * doctor probe target. Read from the multitenancy config (never a hardcoded
 * 'backoffice' literal) so a host that renames the backoffice schema/connection is
 * honored and the fail-closed audit writer does not 503 every AI request. Reads the
 * config repository, which is populated for both register() and boot(), unlike
 * core's getConfig() singleton, seeded only in core's boot(), which runs after AI's
 * register().
 */
function backofficeWiring(app: ApplicationService): { connectionName: string; schemaName: string } {
  const mt = app.config.get<MultitenancyConfigWithAi>('multitenancy')
  const connectionName = mt?.backofficeConnectionName
  const schemaName = mt?.backofficeSchemaName
  if (!connectionName || !schemaName) {
    throw new AIException(
      'config_missing',
      'multitenancy.backofficeConnectionName and multitenancy.backofficeSchemaName are ' +
        'required to wire the AI audit trail.'
    )
  }
  return { connectionName, schemaName }
}

/**
 * Where the fleet's off-site copy stands right now, as a minted reading.
 *
 * `unlooked` and `{ kind: 'measured', standing: { kind: 'current' } }` are deliberately
 * different answers and every caller depends on the distinction: `current` means every
 * committed row is confirmed elsewhere AND no mark sits above its head, `unlooked` means nobody
 * has looked or nothing is wired. A helper that collapsed them would let an unconfigured
 * deployment report the strongest posture in the compliance matrix.
 *
 * A failed read degrades to `unlooked` for the same reason, and the catch is HERE rather than in
 * the mint: `readReplicationStanding` does not swallow, so what reaches a report is either a
 * reading somebody took or a sentence naming the lookup that failed.
 *
 * IT RETURNED A NUMBER UNTIL A8 AND THE NUMBER WAS THE DEFECT ONE LAYER ON. `readReplicationLag`
 * answered `worstReplicationLag`, which clamped a mark above the surviving head to zero, and zero
 * is what the compliance decider reads as "every committed audit row is confirmed off-site" in an
 * ATTESTATION. So the strongest sentence in the matrix was reachable from the state the matrix most
 * needs to refuse, which is worse than the gauge case the invariant was filed about.
 *
 * IT RETURNED A BARE `ReplicationStanding | null` UNTIL D7-I1, and the null was free to write:
 * any call site could hand a report `{ kind: 'current' }` without having read a single mark,
 * which is the cheapest forgery in the file and the strongest claim in the document.
 */
async function readReplicationReading(app: ApplicationService): Promise<ReplicationReading> {
  try {
    return await readReplicationStanding(await app.container.make(AiAuditReplicator))
  } catch {
    return {
      kind: 'unlooked',
      detail:
        'the off-site replication marks could not be read from this database, so how far ' +
        'replication stands is unknown rather than current',
    }
  }
}

/**
 * Whether any host audit destination is registered, as a minted reading.
 *
 * Resolved per report rather than captured at boot, because a host may register a destination
 * in its own `ready()`, after this provider runs. THE THREE CAPABILITY CONTROLS DO NOT CALL
 * THIS and say so instead: `ai_compliance_controls.ts` wrote `offsiteReplication: false` into
 * the posture it built, so the decider's strongest arm was unreachable on every deployment,
 * which is D7-I1's own location.
 */
async function readDestinationReading(app: ApplicationService): Promise<DestinationReading> {
  try {
    return readAuditDestinations(await app.container.make(AuditLogDestinationRegistry))
  } catch {
    return {
      kind: 'unlooked',
      detail:
        'the host audit destination registry could not be resolved, so whether any off-site ' +
        'sink is registered is unknown rather than no',
    }
  }
}

/**
 * The per-tenant metric sink every AI service is wired with, bridged so each
 * write also lands on the process-local Prometheus counters. One helper rather
 * than ten inline closures: the two rails are joined in exactly one place, and a
 * new service cannot be wired onto only one of them by forgetting the other.
 */
function aiMetricSink(metrics: MetricsService): (t: string, n: string, v: number) => void {
  return bridgeAiMetrics((tenantId, name, value) => metrics.emitMetric(tenantId, name, value))
}

/**
 * The policy digest of the request in flight, for the audit sinks.
 *
 * The ambient HTTP context is read HERE rather than in the gateway module, so the
 * value import of `HttpContext` stays in the provider where the other framework
 * value imports already live. Outside a request (a command, a job, a test double)
 * there is no context and the answer is null, which is the truth: nothing resolved a
 * policy for that write.
 */
function readPolicyDigest(): string | null {
  return policyDigestOf(HttpContext.get())
}

/**
 * Install the principal MAC key material, or REFUSE the boot. A7's fail-closed edge.
 *
 * This is the one place in the rail where additive is not available, and the invariant says so
 * in those words. The alternatives were both worse than a refused boot: a fallback to the
 * unkeyed digest leaves the cross-tenant correlation in place on exactly the deployments least
 * likely to notice, and writing keyed digests on some processes and unkeyed ones on others
 * splits one tenant's rows across two derivations with one version stamp.
 *
 * A host with NO `config.ai` block is not refused: the package is unconfigured, no choke point
 * runs, and no row is written. What is refused is a configured deployment with no material,
 * because the next audit row it writes would be the one that cannot be derived.
 *
 * The refusal routes through `failAiConfig`, so it emits the same `guard.ai_config_invalid` as
 * every other boot refusal here rather than a parallel one that could drift.
 */
function installPrincipalMacKey(config: AiConfig | undefined): void {
  const material = process.env[AI_AUDIT_PRINCIPAL_MAC_KEY_ENV]
  if (typeof material === 'string' && material.length > 0) {
    installAiPrincipalMacKeyring({ [AI_PRINCIPAL_HASH_VERSION]: material })
    return
  }
  if (config === undefined || config === null) return
  failAiConfig(
    `[ai] ${AI_AUDIT_PRINCIPAL_MAC_KEY_ENV} is not set, and principal attribution version ` +
      `${AI_PRINCIPAL_HASH_VERSION} is a tenant-scoped keyed MAC. Set it to a per-deployment ` +
      `secret, from the secret store this deployment already has, and keep it: rotating it is ` +
      `a new hash version rather than a new value for this one, because the rows already ` +
      `written are selected by what was derived under the old material. There is deliberately ` +
      `no unkeyed fallback: one would leave the same digest for one person in every tenant on ` +
      `this box, which is the defect this version closes.`
  )
}
/** The kernel's own APP_KEY source (utils/crypto.ts requireAppKey pattern). */
function requireAppKey(): string {
  const appKey = process.env.APP_KEY
  if (!appKey) {
    throw new Error('[ai] APP_KEY is not set; the idempotency MAC key derives from it')
  }
  return appKey
}

// --- Data at rest (GATED) ---
// The `crypto` satellite is an OPTIONAL peer: the AI package works without it (memory is
// app-key sealed, embeddings are plaintext). So it is NEVER value-imported at module load
// (a static import would make the AI provider fail to load whenever crypto is absent);
// the at-rest paths resolve it lazily, and boot fails CLOSED if a host selected an at-rest
// DEK without installing it. Mirrors the admin -> sso optional-peer pattern.

/**
 * The one member of the optional crypto peer's surface these paths read, declared locally because
 * `@adonisjs-lasagna/crypto` is not a package of this repository. It is 117 files of the frozen
 * monorepo and a satellite of its own, so it is not part of the AI's carry, and the frozen body wrote
 * this handle as `typeof import('@adonisjs-lasagna/crypto')`, which TypeScript resolves exactly as it
 * resolves a static import and which therefore cannot compile where the module is absent.
 *
 * A narrow local contract over an optional peer is `12-contracts.md`'s own shape, and the one sol
 * already uses for `opossum` and `bentocache`, so this is the established pattern rather than a
 * stand-in written to clear a red. WHAT IT COSTS IS REAL AND IS WHY THIS ROW IS DECLARED: the two
 * signatures below are a second copy of crypto's surface and nothing here can see that package change
 * them. The day the crypto satellite is carried, this contract is deleted and the `typeof import`
 * comes back, and the ledger row naming `absent-optional-peer` is what points at this place.
 */
interface AiCryptoService {
  encryptField(
    tenant: TenantModelContract,
    subject: string,
    category: string,
    plaintext: string
  ): Promise<string>
  decryptField(
    tenant: TenantModelContract,
    subject: string,
    category: string,
    ciphertext: string
  ): Promise<string>
}

interface CryptoModule {
  CryptoService: new () => AiCryptoService
}

/**
 * The peer's specifier, held in a const and not written as a literal at the import site. TypeScript
 * resolves a literal in a dynamic import, so the frozen spelling is a compile error in every tree
 * that does not have the optional peer, which is every tree here. A const defeats the resolution and
 * leaves the runtime behaviour identical, which is what the `try` below was always for.
 */
const CRYPTO_PEER = '@adonisjs-lasagna/crypto'

/*
 * AND THE PEER IS NO LONGER DECLARED IN `package.json`, by the user's decision of 2026-12-10, which
 * is a change to a published contract and not a tidy-up. A `peerDependencies` entry names a version
 * range a host can install, and there is no published crypto satellite at any version: the entry
 * sent anybody who met the refusal below to `npm i @adonisjs-lasagna/crypto`, which answers 404, so
 * the contract pointed at a package nobody could obtain and the refusal told them to go and get it.
 * The specifier above and the loader beneath are unchanged, because both already work by catching:
 * the day the satellite is carried and published, the entry comes back and nothing else here moves.
 */

/** The narrow seal/open the at-rest paths need, over crypto's fail-closed field-encryption facade. */
interface AiFieldCipher {
  seal: (tenantId: string, subject: string, category: string, plaintext: string) => Promise<string>
  open: (tenantId: string, subject: string, category: string, ciphertext: string) => Promise<string>
}

/** Load the optional crypto peer, or null when it is not installed. */
async function loadCryptoModule(): Promise<CryptoModule | null> {
  try {
    return (await import(CRYPTO_PEER)) as CryptoModule
  } catch {
    return null
  }
}

/**
 * Resolve crypto's field-encryption core into the narrow {@link AiFieldCipher}, or null
 * when crypto is not installed. The `{ id: tenantId }` tenant reference is all the
 * wrapped-DEK store reads (it dereferences only `tenant.id`); the memory hot path holds
 * no full tenant object and runs with no ambient tenancy scope, which is safe because the
 * store's ContextSeal only fires when a scope IS bound (here it is not, so the
 * caller-supplied tenant id is trusted).
 */
async function resolveAiFieldCipher(app: ApplicationService): Promise<AiFieldCipher | null> {
  const mod = await loadCryptoModule()
  if (!mod) return null
  const crypto = await app.container.make(mod.CryptoService)
  const tenantRef = (tenantId: string) => ({ id: tenantId }) as unknown as TenantModelContract
  return {
    seal: (tenantId, subject, category, plaintext) =>
      crypto.encryptField(tenantRef(tenantId), subject, category, plaintext),
    open: (tenantId, subject, category, ciphertext) =>
      crypto.decryptField(tenantRef(tenantId), subject, category, ciphertext),
  }
}

/**
 * Boot gate: a host that selects `tenant-dek` memory or encrypted embeddings
 * MUST have the crypto peer installed, or boot fails CLOSED through the same
 * `guard.ai_config_invalid` choke the config validator uses. Selecting an at-rest DEK is a
 * STRENGTHENING of the default, so there is no acknowledge escape hatch; a host that asked
 * for tenant-DEK memory without crypto must never silently fall back to the fleet key.
 *
 * ON THIS RELEASE THE GATE IS UNCONDITIONAL FOR THOSE TWO SETTINGS, which is what the message
 * says now and did not before. The satellite is not carried into this tree and is published
 * nowhere, so `loadCryptoModule` cannot answer anything but null here and the two settings are
 * unreachable rather than merely unconfigured. The old message named a package and told the
 * operator to install it, which is an instruction that answers 404.
 */
async function assertCryptoPeerForAtRest(app: ApplicationService, ai: AiConfig): Promise<void> {
  const wantsMemoryDek = ai.memory?.encryption === 'tenant-dek'
  const wantsEmbeddingCipher =
    ai.embedding?.encryptContent === true || ai.embedding?.encryptMetadata === true
  if (!wantsMemoryDek && !wantsEmbeddingCipher) return
  if ((await loadCryptoModule()) === null) {
    const which = wantsMemoryDek
      ? 'config.ai.memory.encryption = "tenant-dek"'
      : 'config.ai.embedding.encryptContent/encryptMetadata'
    failAiConfig(
      `[ai] ${which} needs the crypto satellite, and THIS RELEASE DOES NOT CARRY IT: the package is ` +
        'not published at any version, so the setting cannot be satisfied on this deployment and ' +
        'there is nothing to install. Drop the at-rest setting, which leaves memory under the fleet ' +
        'APP_KEY and embeddings in plaintext. The refusal is deliberate and has no acknowledge ' +
        'hatch: a host that asked for a per-tenant DEK must never silently get the fleet key.'
    )
  }
}

/**
 * Build the memory encrypt/decrypt/previous seams for the configured at-rest mode.
 * `'app-key'` (default) reproduces today byte-for-byte: `writeSecret`/`readSecret` under the
 * `aiConversationMemory` secret class, now wrapped in resolved promises and ignoring the
 * tenant id (the fleet key is not per-tenant), plus the `OLD_APP_KEY` grace read.
 * `'tenant-dek'` seals under a per-tenant memory DEK from crypto; a shredded/absent DEK
 * degrades the read to empty (fail-safe), and a KeyProvider outage is surfaced via a
 * distinct metric. No per-blob previous-key grace on that path (KEK rotation lives inside
 * the KeyProvider), so `decryptMemoryPrevious` is unused there.
 */
async function buildMemoryEncryptionSeams(
  app: ApplicationService,
  ai: AiConfig | undefined,
  metrics: MetricsService
): Promise<
  Pick<ConversationMemoryDeps, 'encryptMemory' | 'decryptMemory' | 'decryptMemoryPrevious'>
> {
  const mode = ai?.memory?.encryption ?? DEFAULT_AI_MEMORY_ENCRYPTION
  if (mode === 'tenant-dek') {
    const cipher = await resolveAiFieldCipher(app)
    if (!cipher) {
      // boot() already asserts this; defense in depth for a make() that beats boot.
      failAiConfig(
        '[ai] config.ai.memory.encryption = "tenant-dek" requires the crypto satellite, which is not installed'
      )
    }
    return {
      encryptMemory: (tenantId, plain) =>
        cipher.seal(tenantId, tenantId, AI_MEMORY_DEK_CATEGORY, plain),
      decryptMemory: async (tenantId, ciphertext) => {
        try {
          return await cipher.open(tenantId, tenantId, AI_MEMORY_DEK_CATEGORY, ciphertext)
        } catch (error) {
          // A shredded/absent DEK (`dek_missing`) is the EXPECTED crypto-erase outcome: the
          // read degrades to empty and fires NO error metric (a shred is not a fault). Any
          // other failure (a KMS / KeyProvider outage) is surfaced via the distinct
          // DEK-unavailable metric so it is not mistaken for a botched rotation, then
          // re-thrown so the turn still degrades fail-safe (today's store-outage posture).
          if ((error as { code?: string } | null)?.code !== 'dek_missing') {
            metrics.emitMetric(tenantId, AI_MEMORY_DEK_UNAVAILABLE_METRIC, 1)
          }
          throw error
        }
      },
      decryptMemoryPrevious: undefined,
    }
  }

  const currentAppKey = requireAppKey()
  const oldAppKey = process.env.OLD_APP_KEY
  return {
    encryptMemory: (_tenantId, plain) =>
      Promise.resolve(writeSecret(plain, 'aiConversationMemory')),
    decryptMemory: (_tenantId, cipher) =>
      Promise.resolve(readSecret(cipher, 'aiConversationMemory')),
    decryptMemoryPrevious:
      oldAppKey && oldAppKey !== currentAppKey
        ? (_tenantId, cipher) =>
            Promise.resolve(decryptWithAppKey(cipher, oldAppKey, SECRET_CLASS.aiConversationMemory))
        : undefined,
  }
}

/** Construct a built-in provider from its config block; custom names are host-registered. */
function buildBuiltinProvider(
  name: string,
  ai: AiConfig,
  deps: AIProviderDeps
): AIProviderContract | undefined {
  if (name === 'claude' && ai.claude) return new ClaudeProvider(ai.claude, deps)
  if (name === 'deepseek' && ai.deepseek) return new DeepSeekProvider(ai.deepseek, deps)
  if (name === 'kimi' && ai.kimi) return new KimiProvider(ai.kimi, deps)
  return undefined
}
