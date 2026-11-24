import app from '@adonisjs/core/services/app'
import { MetricsService } from '@adonisjs-lasagna/metrics'
import { resolveTenantRepository } from '@adonisjs-lasagna/sol/sdk'
import { tenancy } from '@adonisjs-lasagna/sol'
import EmbeddingIngestionService from '../retrieval/embedding_ingestion_service.js'
import TenantLivenessWatcher from '../access/tenant_liveness_watcher.js'
import AiPolicyEngine from '../compliance/policy_engine.js'
import AiAuditWriter from '../audit/ai_audit_writer.js'
import AiAuditReader from '../audit/ai_audit_reader.js'
import {
  runAiAuditVerifyJob,
  type AiAuditVerifyJobPayload,
  type AiAuditVerifyJobResult,
} from '../audit/ai_audit_verify_job.js'
import { PgEmbeddingAuditSink } from '../audit/audit_sinks.js'
import { noopEmbeddingAuditSink } from '../audit/audit_seam.js'
import { bridgeAiMetrics } from '../guards/ai_metric_counters.js'

/**
 * N7's brand and its sole minter, published from this entry by the user's decision of 2026-11-20.
 *
 * `AiBatchJobDeps.emitMetric` and `AiIngestionJobDeps.emitMetric` are in this entry's golden, and
 * they are `AiMetricEmitter` now, so a host that hand-builds a deps object cannot satisfy them
 * without the minter. Publishing the type without the minter would be a published requirement no
 * host could meet, which is the shape this repository calls an unreachable control: the brand's
 * whole purpose is that the only route to an emitter is the body that owns the catch, so that body
 * has to come with it.
 *
 * Every host going through `processAiBatchJob` or `processAiIngestionJob`, which is this package's
 * own wiring, is unaffected: the barrel mints the emitter itself, a few lines below.
 */
export { bridgeAiMetrics } from '../guards/ai_metric_counters.js'
export type { AiMetricEmitter } from '../guards/ai_metric_counters.js'

/**
 * N8's brand and its sole minter, published from this entry for the same reason N7's pair is.
 *
 * `BatchProgress` is in this entry's golden and every count on it is a `ReportedCount` now, so the
 * type is read-compatible and CONSTRUCTION-breaking: a host that builds one by hand needs the
 * supported constructor. Publishing a branded type without its mint is a published requirement no
 * host can meet, which is the unreachable control this repository refuses.
 *
 * `BatchSummary` and `IngestionJobResult` are internal, so branding them is free; `BatchProgress` is
 * the one that costs anything, and what it costs is this export.
 */
export { countOf } from './reported_count.js'
export type { ReportedCount } from './reported_count.js'

/**
 * B2's brand, published as a TYPE from this entry because a published signature reaches it.
 *
 * `VectorStoreService.search`'s `opts.limit` is in this entry's golden and it is a
 * `RetrievalLimit` now, so api-extractor refuses the surface without the name: the lesson D11
 * recorded as two predicted names becoming eight, met again. The document claimed the retrieval
 * brand was "additive at the public surface"; it is additive in the sense that nothing a host
 * writes today stops compiling, and it is NOT additive in the sense of adding no name.
 *
 * The MINT is deliberately not published with it, which is the opposite of what N7's brand above
 * needed and for a reason worth the contrast. An `AiMetricEmitter` is something a host has to
 * SUPPLY, so publishing the type without the minter would be a requirement no host could meet. A
 * `RetrievalLimit` is something a host RECEIVES: every published signature that carries one is one
 * this package calls, so the name resolves to nothing constructible outside the package and that
 * is exactly the guarantee. It is the arrangement sol uses for `ActiveTenantScope`.
 */
export type { RetrievalLimit } from '../retrieval/retrieval_limit.js'
import { runAiIngestionJob, type AiIngestionJobResult } from './ai_ingestion_job.js'
import { runAiBatchJob } from './ai_batch_job.js'
import {
  AI_AUDIT_VERIFY_JOB_NAME,
  AI_BATCH_JOB_NAME,
  AI_INGESTION_JOB_NAME,
} from '../config/constants.js'
import type { AiBatchJobResult, BatchProgress } from './batch_offload.js'
import type { MultitenancyConfigWithAi } from '../config/define_config.js'

/**
 * The live wiring for the async ingestion offload's worker half.
 *
 * This package is dispatch-only, like the kernel: it never spawns a BullMQ
 * `Worker`, so the host owns the worker's lifecycle, concurrency and shutdown.
 * The host's per-tenant worker matches on {@link AI_INGESTION_JOB_NAME} and
 * hands the job's data here:
 *
 * @example
 *   import { Worker } from 'bullmq'
 *   import { buildTenantWorkerOptions } from '@adonisjs-lasagna/sol'
 *   import { AI_INGESTION_JOB_NAME, processAiIngestionJob } from '@adonisjs-lasagna/ai/jobs'
 *
 *   const worker = new Worker(
 *     queueNameFor(tenantId),
 *     async (job) => {
 *       if (job.name === AI_INGESTION_JOB_NAME) return processAiIngestionJob(job.data)
 *       if (job.name === AI_BATCH_JOB_NAME) return processAiBatchJob(job)
 *       return myOwnJobs(job)
 *     },
 *     buildTenantWorkerOptions(tenantId)
 *   )
 *
 * The batch processor takes the JOB rather than its data, because a batch is the
 * one thing here that reports progress while it runs and `updateProgress` lives on
 * the job. Only the two members below are used, so BullMQ's `Job` satisfies it
 * structurally and this package still imports nothing from bullmq.
 *
 * Like `routes.ts`, this module imports Adonis service singletons and is
 * therefore boot-unsafe BY DESIGN: import it from a worker entry point, never
 * from a unit spec. The pure job logic lives in `ai_ingestion_job.ts` for those.
 */
export async function processAiIngestionJob(payload: unknown): Promise<AiIngestionJobResult> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const ingestion = await app.container.make(EmbeddingIngestionService)
  const metrics = await app.container.make(MetricsService)
  const liveness = await app.container.make(TenantLivenessWatcher)
  const policyEngine = aiConfig?.compliance ? await app.container.make(AiPolicyEngine) : undefined
  // The digest is per-job, so the sink is built per-job. There is no request for
  // the usual `policyDigestOf(HttpContext.get())` reader to read, and a row
  // claiming `policyDigest: null` while a policy really did govern the ingest
  // would be a false statement in an append-only chain.
  const writer = aiConfig?.audit?.enabled !== false ? await app.container.make(AiAuditWriter) : null

  // Acquired for the run, exactly as the controller acquires it for a request: a
  // tenant suspended or deleted while its job is mid-fetch aborts rather than
  // finishing an ingest into a schema that is going away.
  const tenantId = readTenantId(payload)
  const held = liveness.acquire(tenantId)
  try {
    return await runAiIngestionJob(
      {
        ingestion,
        resolveTenant: async (id) => (await resolveTenantRepository()).findByIdOrFail(id),
        // Background work ON a serving tenant, so `job` and `serve` alone: an ingestion or batch
        // run for a suspended tenant would be work nobody asked for against a tenant nobody serves.
        runScoped: (tenant, fn) => tenancy.run(tenant, { entry: 'job', accepts: ['serve'] }, fn),
        signal: held.signal,
        config: aiConfig,
        policyEngine,
        makeAudit: (digest) =>
          writer ? new PgEmbeddingAuditSink(writer, () => digest) : noopEmbeddingAuditSink,
        emitMetric: bridgeAiMetrics((id, name, value) => metrics.emitMetric(id, name, value)),
      },
      payload
    )
  } finally {
    held.dispose()
  }
}

/** The slice of a BullMQ `Job` a batch needs: its data, and somewhere to publish counts. */
export interface AiBatchJobHandle {
  readonly data: unknown
  updateProgress(value: object): Promise<void>
}

/**
 * The live wiring for a batched ingest.
 *
 * The same singletons the single ingest resolves, plus the progress seam. Note
 * what it does NOT do differently: there is no batch-specific ingestion service
 * and no batch-specific audit sink, because a batch is N single documents run
 * through the machine that already exists.
 */
export async function processAiBatchJob(job: AiBatchJobHandle): Promise<AiBatchJobResult> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const ingestion = await app.container.make(EmbeddingIngestionService)
  const metrics = await app.container.make(MetricsService)
  const liveness = await app.container.make(TenantLivenessWatcher)
  const policyEngine = aiConfig?.compliance ? await app.container.make(AiPolicyEngine) : undefined
  const writer = aiConfig?.audit?.enabled !== false ? await app.container.make(AiAuditWriter) : null

  const tenantId = readTenantId(job.data)
  const held = liveness.acquire(tenantId)
  try {
    return await runAiBatchJob(
      {
        ingestion,
        resolveTenant: async (id) => (await resolveTenantRepository()).findByIdOrFail(id),
        // Background work ON a serving tenant, so `job` and `serve` alone: an ingestion or batch
        // run for a suspended tenant would be work nobody asked for against a tenant nobody serves.
        runScoped: (tenant, fn) => tenancy.run(tenant, { entry: 'job', accepts: ['serve'] }, fn),
        signal: held.signal,
        config: aiConfig,
        policyEngine,
        makeAudit: (digest) =>
          writer ? new PgEmbeddingAuditSink(writer, () => digest) : noopEmbeddingAuditSink,
        emitMetric: bridgeAiMetrics((id, name, value) => metrics.emitMetric(id, name, value)),
        reportProgress: (progress: BatchProgress) => job.updateProgress({ ...progress }),
      },
      job.data
    )
  } finally {
    held.dispose()
  }
}

/**
 * The tenant id, read off the raw payload only to scope the liveness handle. The
 * REAL parse (and every refusal it can make) is the job's, so a malformed payload
 * simply gets an unscoped handle here and is rejected a moment later where the
 * rejection is auditable.
 */
function readTenantId(payload: unknown): string {
  const id = (payload as { tenantId?: unknown } | null)?.tenantId
  return typeof id === 'string' ? id : ''
}

export {
  AI_AUDIT_VERIFY_JOB_NAME,
  AI_BATCH_JOB_NAME,
  AI_INGESTION_JOB_NAME,
} from '../config/constants.js'
export { runAiAuditVerifyJob } from '../audit/ai_audit_verify_job.js'
export type {
  AiAuditVerifyJobDeps,
  AiAuditVerifyJobPayload,
  AiAuditVerifyJobResult,
} from '../audit/ai_audit_verify_job.js'
// The verdict union reaches this entry through the job's deps, so the entry publishes it: a host
// writing its own worker around `runAiAuditVerifyJob` has to be able to name what it hands back.
export type {
  AiAuditVerdict,
  AiAuditVerifyBreak,
  AiAuditVerifyResult,
  WalkedHeads,
} from '../audit/audit_chain_verify.js'
export { AI_AUDIT_VERDICTS } from '../audit/audit_chain_verify.js'
export { AI_ANCHOR_SOURCES } from '../audit/audit_anchor.js'
// A6's posture reaches this entry through `AIAuditConfig`, which the jobs surface publishes.
export { AI_AUDIT_ANCHOR_MODES } from '../config/constants.js'
export type { AiAuditAnchorMode } from '../config/constants.js'
export type {
  AiAnchorSource,
  AnchorReconciliation,
  AnchorReconciliationShape,
} from '../audit/audit_anchor.js'
export { runAiIngestionJob } from './ai_ingestion_job.js'
export { runAiBatchJob } from './ai_batch_job.js'
export type { AiIngestionJobDeps, AiIngestionJobResult } from './ai_ingestion_job.js'
export type { AiBatchJobDeps } from './ai_batch_job.js'
export type {
  AiBatchJobResult,
  BatchItemOutcome,
  BatchItemReport,
  BatchProgress,
} from './batch_offload.js'

// THE TYPES THIS ENTRY'S OWN SIGNATURES REACH, published rather than left forgotten.
//
// Every name below appeared in a published signature of this entry while the entry exported no name
// for it, so api-extractor wrote an `ae-forgotten-export` warning INTO `etc/*.api.md` and the golden
// shipped carrying its own complaint. `03-public-surface.md` section 2a names that exact shape, and
// `01-diagnosis.md` names it as the habit of the tree sol replaces: the public-surface tool's own
// warnings sitting committed inside the golden it diffs against. ABI-02 refuses it now, which is how
// the AI carry found them.
//
// The set is TRANSITIVE and was closed by iteration rather than by reading: publishing a type
// publishes its own references' names into the report in turn, so the first pass over this entry
// raised 123 names and each pass after it raised what the previous one revealed.
//
// They are `export type` and never `export`, so the RUNTIME surface does not move: what a host could
// import before these lines is what it can import after. What changes is that a signature naming one
// of these is nameable by the host that has to satisfy it, which is the only reason a published
// signature may mention a type at all.
export type { AI_CAPABILITY_IDS, CapabilityId } from '../compliance/capabilities.js'
export type {
  AiPolicyEngineDeps,
  PolicyResolution,
  RequestPolicy,
} from '../compliance/policy_engine.js'
export type {
  AIComplianceConfig,
  ApplicableProfilesResolver,
  ComplianceDecision,
  ComplianceRefusal,
  DeployPosture,
  EgressFacts,
  Obligation,
  ObligationRequirement,
  OutputDlpPosture,
  RegulatoryProfile,
} from '../compliance/types.js'
export type {
  AI_DLP_ACTIONS,
  AI_DLP_DETECTORS,
  AI_PRESETS,
  AiDlpAction,
  AiDlpDetector,
  AiPreset,
} from '../config/constants.js'
export type {
  AIAnomalyConfig,
  AIAnomalySummary,
  AIAuditConfig,
  AIAuditReplicationConfig,
  AICompanionConfig,
  AICostConfig,
  AIDocumentsConfig,
  AIEmbeddingConfig,
  AIExtractConfig,
  AIExtractPromptTurn,
  AIImageSignature,
  AIImageSignatureClause,
  AIIngestionConfig,
  AIInjectionConfig,
  AIMemoryConfig,
  AIModelRouteConfig,
  AIModelsConfig,
  AIOutputDlpConfig,
  AIProviderCircuitConfig,
  AIProviderConfig,
  AIProviderName,
  AIResilienceConfig,
  AIRetrievalConfig,
  AISelfHostedConfig,
  AITaskDeclaration,
  AIToolAuthorizer,
  AIToolHostDefinition,
  AIToolResolver,
  AIToolsConfig,
  AIVisionConfig,
  AiConfig,
  AiSemanticCacheConfig,
  CompanionHandoffAuthorizer,
  HostSeam,
  HostSeamFunction,
  HostSeamRunner,
  InjectionClassifier,
  InjectionVerdict,
  ModelPrice,
  ModelPriceResolver,
  RedactOutput,
  RerouteResolver,
  ResidencyPosture,
  ResidencyResolver,
  ResidencySeam,
  RetrievalFilter,
  RetrievalScope,
  TenantAccessSeam,
  ToolContext,
  ToolScope,
} from '../config/define_config.js'
export type { AIErrorCode, AI_ERROR_CODES } from '../runtime/ai_exception.js'
export type {
  AiAuditReplicationBatch,
  AiAuditReplicationSink,
  AiEmbeddingAuditEvent,
  AiEmbeddingAuditSink,
  // A7's two brands. Published because `AiEmbeddingAuditEvent` names them: a host writing its own
  // embedding audit sink reads `actorHash` and `sourceHash`, and a type it cannot name is a field
  // it cannot declare a variable for.
  PrincipalMac,
  SourceMac,
} from '../audit/audit_seam.js'
export type { ExtractSchema } from '../extraction/extract_schema.js'
export type {
  EmbeddingIngestionDeps,
  IngestionQuota,
  IngestionRequest,
  IngestionResult,
  OffloadHolds,
  OffloadReserveRequest,
  OffloadRunRequest,
} from '../retrieval/embedding_ingestion_service.js'
// P1's brand, on the same footing as W3's `ProviderAdmission` and A7's two above, and reached the
// same way: `EmbeddingIngestionService.providerFingerprint` is in this entry's golden and answers
// it now, so api-extractor wrote `ae-forgotten-export` into the report and the golden would have
// shipped carrying its own complaint. That is the exact shape the block above this one exists to
// refuse.
//
// WHAT IT COSTS AND WHAT IT DOES NOT. `export type` only, so the runtime surface does not move. The
// brand key is a `unique symbol` `cost/ai_rate_limiter.ts` does not export, so this type has no
// inhabitants a host can build and naming it buys them nothing but the ability to declare a
// variable for a value they already have: the getter's answer is still assignable to `string`, so
// every host reading it is unaffected. What a host CANNOT do, which is the invariant, is produce one
// to hand to the limiter.
export type { AiRateLimitFingerprint } from '../cost/ai_rate_limiter.js'
export type {
  // W3's admission. Published because `ProviderCircuitSeam` names it in both of its methods: a
  // host wiring its own circuit has to be able to name what `admit` returns and what `record`
  // takes. The BRAND KEY is still unnameable, so this type has no inhabitants a host can build,
  // which is the invariant: the only way to hold one is to have been admitted.
  ProviderAdmission,
  ProviderCircuitKey,
  ProviderCircuitSeam,
  ProviderOutcome,
} from '../egress/provider_circuit.js'
// The mint, for a host's own double or a reroute that admits elsewhere. Exported as a VALUE and
// named rather than left to a cast, which is the trade W3 makes explicit: a double needs the type,
// and the alternatives were a cast the scan refuses or a nameable brand, which is no brand at all.
export { admissionFor } from '../egress/provider_circuit.js'
export type {
  EmbeddingInput,
  VectorDb,
  VectorMatch,
  VectorQueryClient,
  VectorSearchQuery,
  VectorStoreDeps,
  VectorStoreDriver,
} from '../retrieval/vector_store_service.js'
export type {
  AIEmbeddingCapabilities,
  AIEmbeddingProviderContract,
  AIEmbeddingRequest,
  AIEmbeddingResult,
} from '../config/ai_embedding_contract.js'
export type { AIToolDefinition } from '../config/ai_provider_contract.js'
export type {
  DocumentPage,
  DocumentPaginateRequest,
  DocumentPaginator,
  PaginatedDocument,
} from '../config/document_paginator.js'
export type {
  AIFieldPredicate,
  AIFieldPredicateCheck,
  AIFieldPredicateContext,
} from '../config/field_predicate.js'
export type { ImagePrepareRequest, ImagePreparer, PreparedImage } from '../config/image_preparer.js'
export type {
  AiModelCapability,
  AiModelStatus,
  AiRouteCriterion,
  ModelCatalog,
  ModelCatalogEntry,
  ModelCatalogRequest,
  ModelCatalogResolver,
} from '../config/model_catalog.js'
export type { OutputParseRequest, OutputParser } from '../config/output_parser.js'
export type {
  AIReference,
  AIReferenceContext,
  AIReferenceResolver,
} from '../config/reference_resolver.js'
export type {
  AIExtractReviewCheck,
  AIExtractReviewContext,
  AIExtractReviewRule,
  AIExtractReviewSummary,
} from '../config/review_rule.js'
export type { default as AiPolicyEngine } from '../compliance/policy_engine.js'
export type { default as EmbeddingIngestionService } from '../retrieval/embedding_ingestion_service.js'
export type { default as VectorStoreService } from '../retrieval/vector_store_service.js'

/**
 * The worker half of the SCHEDULED audit verify.
 *
 * The host's per-tenant worker matches on {@link AI_AUDIT_VERIFY_JOB_NAME} exactly as it does
 * for the two ingestion jobs, and this package stays dispatch-only: it never spawns a `Worker`,
 * so concurrency, retry policy and shutdown stay where the operator can see them.
 *
 * IT VERIFIES INCREMENTALLY, which is the one place in this rail that trade is right. An
 * incremental walk re-checks only `seq > checkpoint.seq`, so a row rewritten below the mark is
 * not recomputed again, and the mark attests the rows below it were clean when it was written.
 * A nightly sweep over every tenant's whole history is the thing an operator turns off, and the
 * full re-walk stays one command away: `node ace tenant:ai:audit:verify`.
 */
export async function processAiAuditVerifyJob(
  payload: AiAuditVerifyJobPayload
): Promise<AiAuditVerifyJobResult> {
  const reader = await app.container.make(AiAuditReader)
  const metrics = await app.container.make(MetricsService)
  const logger = await app.container.make('logger')
  return runAiAuditVerifyJob(
    {
      runScoped: (tenant, fn) => tenancy.run(tenant, { entry: 'job', accepts: ['serve'] }, fn),
      resolveTenant: async (tenantId) => (await resolveTenantRepository()).findById(tenantId),
      verifyChain: (tenantId) => reader.verifyChain(tenantId, { incremental: true }),
      emitMetric: bridgeAiMetrics((id, name, value) => metrics.emitMetric(id, name, value)),
      // NO `console.*` IN THIS PACKAGE, which `check-ai-no-prompt-logging-for-training.mjs` rule
      // catches by name: a raw console write is how prompt text reaches a log that was never
      // meant to carry any. The metadata-only logger is the one every other job here uses.
      warn: (message) => logger.warn(message),
    },
    payload
  )
}
