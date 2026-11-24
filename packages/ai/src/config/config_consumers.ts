// `import type`, so this table adds no runtime edge to `config_keys.generated.ts`: the `Record`'s
// key type is derived from the array's TYPE and the array itself is never read here.
import type { AI_CONFIG_FIELDS } from './config_keys.generated.js'

/**
 * Who reads each config field, declared, so that a knob nobody consults has to be written down as
 * one.
 *
 * B7 of `design/ai-rebuild/13-config-boot.md` (D10-I7). R4 is the severest pattern in this domain,
 * a control resolved, validated, documented and then read by nobody, and this rail filed it three
 * times: `companion.handoffPerMinute`, `semanticCache.maxDistance` and
 * `providerCircuit.volumeThreshold`. The first answer was a mount-time question about one field and
 * the review killed it correctly, because `handoffPerMinute` already resolves to a shipped default
 * and the rule would have broken every companion deployment to restate a number that exists. The
 * altitude the location needs is one level up and one stage earlier: not "did the host set this
 * number" but "does anything read it", asked of every field at build time.
 *
 * ## THIS FILE IS HAND-WRITTEN AND ITS KEY LIST IS NOT
 *
 * The same division `config_blocks.ts` has, and the same mechanism: {@link AI_CONFIG_FIELDS} is
 * generated from `define_config.ts` with heritage resolved, and this `Record` is total over it. So
 * a field added to any config interface does not compile until somebody classifies it, and a field
 * deleted from the surface does not compile either. That half is a TYPE.
 *
 * ## WHAT THE SPLIT MEASURES, WHICH IS NOT WHAT THE INVARIANT PREDICTED
 *
 * B7 expects this table to close "`handoffPerMinute` and the roughly twenty knobs nobody has
 * checked". Derived against the tree: 197 of the 200 leaves have a reader outside `config/`, and
 * only three do not. The twenty were real when the rail was written and eleven rails have since
 * wired them, `handoffPerMinute` among them: D8-I1 landed its bucket key and
 * `cost/ai_rate_limiter.ts` reads it into a live policy, which is exactly what the fix order's
 * CROSS row said would make `{ kind: 'read' }` the honest entry rather than `resolved_only`.
 *
 * So the value of this table is PROSPECTIVE and it should be read that way. It is not a backlog of
 * twenty dead knobs; it is the reason the twenty-first cannot arrive in silence.
 *
 * ## WHAT IT DOES NOT BUY, in the invariant's own words
 *
 * **Nothing forces the classification to be true.** An author can name a module that never reads
 * the field, and the check passes the day the wiring lands and passes wrongly the day somebody
 * reads a different policy instead; a mention inside a dead branch counts as a mention, which is
 * the distinction that cost D3-I7 a rewrite, and nothing short of dataflow analysis closes it. What
 * the mechanism buys is that the false statement has to be WRITTEN DOWN AS A SENTENCE next to three
 * shipped docblocks that already assert it, instead of being the absence of a thought.
 *
 * It also classifies config FIELDS and not injected dependencies, so it does not see the same root
 * wearing a dependency-injection costume.
 *
 * ## THE ROWS WERE DERIVED AND NOT TYPED
 *
 * By walking every module outside `config/` for the field's identifier in a property-access,
 * string-index or destructuring position, which is the same reading `check-ai-config-consumers.mjs`
 * does. Two hundred hand-typed module paths would be wrong in ways nobody could find, and the scan
 * only asks whether the named module mentions the identifier, so a typo would pass. `config/` is
 * excluded from that walk on purpose: every one of the 200 is named in `validate_config.ts` by
 * construction, so a validator mentioning a field is the question rather than the answer.
 */
export type FieldConsumer =
  | { readonly kind: 'read'; readonly module: string }
  | { readonly kind: 'validate_only'; readonly why: string }
  | { readonly kind: 'resolved_only'; readonly resolver: string; readonly why: string }

export const AI_CONFIG_CONSUMERS: Record<(typeof AI_CONFIG_FIELDS)[number], FieldConsumer> = {
  'accessAuthorizerTimeoutMs': { kind: 'read', module: 'src/access/access_gate.ts' },
  'acknowledgeInertSimilarityTier': {
    kind: 'validate_only',
    why:
      "B2's paired acknowledgement, and its only consumer is the boot relation that refuses " +
      '`semanticCache.maxDistance` with no `embedding` block. `bound_relations.ts` reads it to ' +
      'decide whether to refuse, which is the whole of its job: a host saying it knows the ' +
      'similarity tier is inert is answering a boot question and nothing at request time has any ' +
      'use for the answer. This is the honest reading of the field B2 calls its own weakest ' +
      'mechanism.',
  },
  'acknowledgeNoMembershipGate': { kind: 'read', module: 'src/access/access_gate.ts' },
  'acknowledgeSinglePodIdempotency': { kind: 'read', module: 'src/async/idempotency.ts' },
  'acknowledgeUnattributedPurge': {
    kind: 'read',
    module: 'src/compliance/commands/tenant_ai_purge.ts',
  },
  'acknowledgeUnbudgetedAiTokens': { kind: 'read', module: 'src/diagnostics/ai_budget_check.ts' },
  'acknowledgeUnscopedRetrieval': { kind: 'read', module: 'src/access/access_gate.ts' },
  'allowedProviders': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'audit.anchorMode': { kind: 'read', module: 'src/audit/ai_audit_writer.ts' },
  'audit.anomaly.threshold': { kind: 'read', module: 'src/audit/ai_audit_anomaly_watcher.ts' },
  'audit.anomaly.windowMs': { kind: 'read', module: 'src/audit/ai_audit_anomaly_watcher.ts' },
  'audit.authorizeAudit': { kind: 'read', module: 'src/access/access_gate.ts' },
  'audit.enabled': { kind: 'read', module: 'src/audit/commands/ai_audit_archive.ts' },
  'audit.onAnomaly': { kind: 'read', module: 'src/audit/ai_audit_anomaly_watcher.ts' },
  'audit.replication.sink': { kind: 'read', module: 'src/audit/ai_audit_replicator.ts' },
  'audit.requireAnchoredVerify': { kind: 'read', module: 'src/audit/commands/ai_audit_verify.ts' },
  'audit.verify.schedule': { kind: 'read', module: 'src/boot/ai_provider.ts' },
  'authorizeAIAccess': { kind: 'read', module: 'src/access/access_gate.ts' },
  'claude.allowedModels': { kind: 'read', module: 'src/egress/model_router.ts' },
  'claude.apiKey': { kind: 'read', module: 'src/egress/providers/claude_provider.ts' },
  'claude.apiVersion': { kind: 'read', module: 'src/egress/providers/claude_provider.ts' },
  'claude.baseUrl': { kind: 'read', module: 'src/egress/providers/claude_provider.ts' },
  'claude.defaultModel': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'companion.acceptedMediaTypes': {
    kind: 'read',
    module: 'src/companion/ai_companion_controller.ts',
  },
  'companion.acknowledgeNoCompanionGate': { kind: 'read', module: 'src/boot/mount_gate.ts' },
  'companion.attachPerUserPerMinute': { kind: 'read', module: 'src/cost/ai_rate_limiter.ts' },
  'companion.authorizeHandoff': {
    kind: 'read',
    module: 'src/companion/ai_companion_controller.ts',
  },
  'companion.enabled': { kind: 'read', module: 'src/boot/routes.ts' },
  'companion.handoffPerMinute': { kind: 'read', module: 'src/cost/ai_rate_limiter.ts' },
  'companion.handoffPerTenantPerMinute': {
    kind: 'read',
    module: 'src/cost/ai_rate_limiter.ts',
  },
  // `ai_companion_controller.ts` AND NOT `companion_limiter.ts`, WHICH REFUTES HALF OF
  // DECISION 4. `COMPANION_BOUND_CONSUMERS` names the limiter for this key and it is right to:
  // that table is over RESOLVED SETTINGS and names where a bound is applied. This table is over
  // declared config FIELDS and names where the field is read, and the controller reads
  // `settings.maxStreamsPerUser` and hands the limiter a `cap` argument that never carries the
  // name. The scan caught this the moment the row was pointed at the limiter.
  'companion.maxStreamsPerUser': {
    kind: 'read',
    module: 'src/companion/ai_companion_controller.ts',
  },
  'companion.payloadMaxBytes': { kind: 'read', module: 'src/companion/ai_companion_controller.ts' },
  'companion.sessionTtlMs': { kind: 'read', module: 'src/companion/companion_session.ts' },
  'companion.tokenTtlMs': { kind: 'read', module: 'src/companion/companion_session.ts' },
  'compliance.applicableProfiles': { kind: 'read', module: 'src/compliance/policy_engine.ts' },
  'compliance.now': { kind: 'read', module: 'src/compliance/generated_controls.ts' },
  'compliance.profiles[].id': { kind: 'read', module: 'src/compliance/ai_compliance_service.ts' },
  'compliance.profiles[].manifestVersion': {
    kind: 'validate_only',
    why:
      'The one field whose entire purpose is a boot refusal: a profile authored against a ' +
      'capability manifest NEWER than the one this library publishes is refused, because the remedy ' +
      'is to upgrade the satellite and no evaluation could be correct against an unknown manifest. ' +
      'Nothing reads it afterwards, and a `read` entry here would be a false sentence about a field ' +
      'that has already done its work.',
  },
  'compliance.profiles[].obligations[].citation': {
    kind: 'read',
    module: 'src/compliance/generated_controls.ts',
  },
  'compliance.profiles[].obligations[].effectiveFrom': {
    kind: 'read',
    module: 'src/compliance/evaluate.ts',
  },
  'compliance.profiles[].obligations[].effectiveUntil': {
    kind: 'read',
    module: 'src/compliance/evaluate.ts',
  },
  'compliance.profiles[].obligations[].framework': {
    kind: 'read',
    module: 'src/compliance/generated_controls.ts',
  },
  'compliance.profiles[].obligations[].id': {
    kind: 'read',
    module: 'src/compliance/ai_compliance_service.ts',
  },
  'compliance.profiles[].obligations[].requires[].capability': {
    kind: 'read',
    module: 'src/compliance/evaluate.ts',
  },
  'compliance.profiles[].obligations[].severity': {
    kind: 'read',
    module: 'src/compliance/evaluate.ts',
  },
  'compliance.profiles[].obligations[].title': {
    kind: 'read',
    module: 'src/compliance/generated_controls.ts',
  },
  'compliance.resolverTimeoutMs': { kind: 'read', module: 'src/compliance/policy_engine.ts' },
  'cost.acknowledgeUnbudgeted': { kind: 'read', module: 'src/cost/cost_gate.ts' },
  'cost.charsPerTokenEstimate': { kind: 'read', module: 'src/cost/cost_gate.ts' },
  'cost.currency': { kind: 'read', module: 'src/cost/ai_budget_controller.ts' },
  'cost.maxRequestMicros': { kind: 'read', module: 'src/cost/cost_gate.ts' },
  'cost.priceBook': { kind: 'read', module: 'src/cost/cost_gate.ts' },
  'cost.priceBookTimeoutMs': { kind: 'read', module: 'src/cost/cost_gate.ts' },
  'cost.softThresholdRatio': { kind: 'read', module: 'src/cost/cost_gate.ts' },
  'deepseek.allowedModels': { kind: 'read', module: 'src/egress/model_router.ts' },
  'deepseek.apiKey': { kind: 'read', module: 'src/egress/providers/base_provider.ts' },
  'deepseek.apiVersion': { kind: 'read', module: 'src/egress/providers/claude_provider.ts' },
  'deepseek.baseUrl': { kind: 'read', module: 'src/egress/embedding_provider_registry.ts' },
  'deepseek.defaultModel': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'defaultProvider': { kind: 'read', module: 'src/egress/tenant_provider_selection.ts' },
  'documents.maxDocumentChars': { kind: 'read', module: 'src/extraction/document_paginate.ts' },
  'documents.maxPageChars': { kind: 'read', module: 'src/extraction/document_paginate.ts' },
  'documents.maxPages': { kind: 'read', module: 'src/extraction/document_paginate.ts' },
  'documents.paginateTimeoutMs': { kind: 'read', module: 'src/extraction/document_paginate.ts' },
  'documents.paginator.contractVersion': {
    kind: 'read',
    module: 'src/egress/ai_provider_registry.ts',
  },
  'documents.paginator.paginate': { kind: 'read', module: 'src/extraction/document_paginate.ts' },
  'embedding.allowedModels': {
    kind: 'read',
    module: 'src/egress/providers/openai_compatible_embedding_provider.ts',
  },
  'embedding.apiKey': {
    kind: 'read',
    module: 'src/egress/providers/openai_compatible_embedding_provider.ts',
  },
  'embedding.apiVersion': { kind: 'read', module: 'src/egress/providers/claude_provider.ts' },
  'embedding.authorizeIngestion': { kind: 'read', module: 'src/access/access_gate.ts' },
  'embedding.baseUrl': { kind: 'read', module: 'src/egress/embedding_provider_registry.ts' },
  'embedding.defaultModel': { kind: 'read', module: 'src/egress/embedding_provider_registry.ts' },
  'embedding.dimension': { kind: 'read', module: 'src/retrieval/embedding_ingestion_service.ts' },
  'embedding.encryptContent': { kind: 'read', module: 'src/retrieval/vector_store_service.ts' },
  'embedding.encryptMetadata': { kind: 'read', module: 'src/retrieval/vector_store_service.ts' },
  'embedding.ingestion.enabled': { kind: 'read', module: 'src/async/index.ts' },
  'embedding.ingestion.maxDocuments': { kind: 'read', module: 'src/async/batch_offload.ts' },
  'embedding.ingestionMaxBytes': {
    kind: 'read',
    module: 'src/retrieval/embedding_ingestion_service.ts',
  },
  'embedding.ingestionTimeoutMs': {
    kind: 'read',
    module: 'src/retrieval/embedding_ingestion_service.ts',
  },
  'embedding.maxBatchChunks': { kind: 'read', module: 'src/retrieval/ai_embed_controller.ts' },
  'embedding.maxChunkChars': { kind: 'read', module: 'src/retrieval/ai_embed_controller.ts' },
  'embedding.maxEmbeddingTokens': {
    kind: 'read',
    module: 'src/retrieval/embedding_ingestion_service.ts',
  },
  'embedding.maxMetadataBytes': { kind: 'read', module: 'src/retrieval/ai_embed_controller.ts' },
  'embedding.provider': { kind: 'read', module: 'src/egress/embedding_provider_registry.ts' },
  'extract.inspectBody': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'extract.maxOutputChars': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'extract.maxReferences': { kind: 'read', module: 'src/extraction/derivation_trace.ts' },
  'extract.maxRepairAttempts': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'extract.parseOutput.contractVersion': {
    kind: 'read',
    module: 'src/egress/ai_provider_registry.ts',
  },
  'extract.parseOutput.parse': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'extract.parseTimeoutMs': { kind: 'read', module: 'src/extraction/structured_output.ts' },
  'extract.predicateTimeoutMs': { kind: 'read', module: 'src/extraction/field_predicates.ts' },
  'extract.predicates[].check': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'extract.predicates[].contractVersion': {
    kind: 'read',
    module: 'src/egress/ai_provider_registry.ts',
  },
  'extract.predicates[].name': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'extract.predicates[].onFail': { kind: 'read', module: 'src/extraction/derivation_trace.ts' },
  'extract.predicates[].schemas': { kind: 'read', module: 'src/extraction/extract_registry.ts' },
  'extract.prompt[].content': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'extract.prompt[].role': { kind: 'read', module: 'src/extraction/extract_turns.ts' },
  'extract.referenceConcurrency': { kind: 'read', module: 'src/extraction/reference_gate.ts' },
  'extract.referenceTimeoutMs': { kind: 'read', module: 'src/extraction/reference_gate.ts' },
  'extract.resolveReference.contractVersion': {
    kind: 'read',
    module: 'src/egress/ai_provider_registry.ts',
  },
  'extract.reviewTimeoutMs': { kind: 'read', module: 'src/extraction/review_gate.ts' },
  'extract.review[].contractVersion': {
    kind: 'read',
    module: 'src/egress/ai_provider_registry.ts',
  },
  'extract.review[].name': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'extract.review[].schemas': { kind: 'read', module: 'src/extraction/extract_registry.ts' },
  'extract.review[].summarize': { kind: 'read', module: 'src/extraction/review_gate.ts' },
  'extract.review[].when': { kind: 'read', module: 'src/extraction/review_gate.ts' },
  'extract.schemas.*.description': {
    kind: 'read',
    module: 'src/extraction/ai_extract_controller.ts',
  },
  'extract.schemas.*.name': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'heartbeatMs': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'idempotencyTtlMs': { kind: 'read', module: 'src/boot/ai_provider.ts' },
  'injection.classifier': { kind: 'read', module: 'src/access/injection_gate.ts' },
  'injection.classifierTimeoutMs': { kind: 'read', module: 'src/access/injection_gate.ts' },
  'injection.onError': { kind: 'read', module: 'src/access/injection_gate.ts' },
  'injection.scanRetrieved': { kind: 'read', module: 'src/diagnostics/ai_injection_check.ts' },
  'kimi.allowedModels': { kind: 'read', module: 'src/egress/model_router.ts' },
  'kimi.apiKey': { kind: 'read', module: 'src/egress/providers/base_provider.ts' },
  'kimi.apiVersion': { kind: 'read', module: 'src/egress/providers/claude_provider.ts' },
  'kimi.baseUrl': { kind: 'read', module: 'src/egress/embedding_provider_registry.ts' },
  'kimi.defaultModel': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'maxPromptChars': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'maxTokens': { kind: 'read', module: 'src/async/idempotency.ts' },
  'memory.encryption': { kind: 'read', module: 'src/boot/ai_provider.ts' },
  'memory.maxChars': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'memory.maxTurns': { kind: 'read', module: 'src/chat/conversation_memory_service.ts' },
  'memory.ttlMs': { kind: 'read', module: 'src/chat/conversation_memory_service.ts' },
  'models.catalog.contractVersion': { kind: 'read', module: 'src/egress/ai_provider_registry.ts' },
  'models.catalog.resolve': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'models.resolverTimeoutMs': { kind: 'read', module: 'src/compliance/policy_engine.ts' },
  'models.route.order': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'models.tasks.*.requires': { kind: 'read', module: 'src/async/task_requirements.ts' },
  'outputDlp.detectors': { kind: 'read', module: 'src/compliance/deciders.ts' },
  'outputDlp.onMatch': { kind: 'read', module: 'src/compliance/posture.ts' },
  'outputDlp.overlapChars': { kind: 'read', module: 'src/extraction/output_gate.ts' },
  'preset': {
    kind: 'resolved_only',
    resolver: 'src/config/config_preset.ts',
    why:
      'Expanded into the blocks it names and then REMOVED from the config, so by the time any ' +
      'request-path module could read it the key does not exist. This is the category the invariant ' +
      'wanted a name for: a field clamped into a settings object and read by nothing is ' +
      'indistinguishable from a field nobody wired unless somebody writes down which it is.',
  },
  'providerCircuit.enabled': { kind: 'read', module: 'src/async/index.ts' },
  'providerCircuit.errorRateThreshold': { kind: 'read', module: 'src/egress/provider_circuit.ts' },
  'providerCircuit.openMs': { kind: 'read', module: 'src/egress/provider_circuit.ts' },
  'providerCircuit.reroute': { kind: 'read', module: 'src/egress/provider_circuit.ts' },
  'providerCircuit.rerouteResolver': { kind: 'read', module: 'src/egress/provider_circuit.ts' },
  'providerCircuit.slowRateThreshold': { kind: 'read', module: 'src/egress/provider_circuit.ts' },
  'providerCircuit.slowTtfbMs': { kind: 'read', module: 'src/egress/provider_circuit.ts' },
  'providerCircuit.volumeThreshold': { kind: 'read', module: 'src/egress/provider_circuit.ts' },
  'providerCircuit.windowMs': { kind: 'read', module: 'src/audit/ai_audit_anomaly_watcher.ts' },
  'purgeStatementTimeoutMs': { kind: 'read', module: 'src/retrieval/vector_store_service.ts' },
  'rateLimit.limit': { kind: 'read', module: 'src/audit/ai_audit_controller.ts' },
  'rateLimit.windowSeconds': { kind: 'read', module: 'src/cost/ai_rate_limiter.ts' },
  'redactOutput': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'residency': { kind: 'read', module: 'src/access/gate_chain.ts' },
  'residencyResolverTimeoutMs': { kind: 'read', module: 'src/egress/residency_gate.ts' },
  'resilience.companion.policy': { kind: 'read', module: 'src/runtime/resilience_seam.ts' },
  'resilience.idempotency.policy': { kind: 'read', module: 'src/runtime/resilience_seam.ts' },
  'resilience.memory.policy': { kind: 'read', module: 'src/runtime/resilience_seam.ts' },
  'resilience.rateLimit.policy': { kind: 'read', module: 'src/runtime/resilience_seam.ts' },
  'resolvePrincipal': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'retrieval.defaultLimit': { kind: 'read', module: 'src/retrieval/retrieval_limit.ts' },
  'retrieval.maxContextChars': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'retrieval.maxContextItems': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'retrieval.maxLimit': { kind: 'read', module: 'src/retrieval/retrieval_limit.ts' },
  'retrieval.maxQueryChars': { kind: 'read', module: 'src/retrieval/ai_retrieve_controller.ts' },
  'retrieval.retrievalFilter': {
    kind: 'read',
    module: 'src/diagnostics/ai_retrieval_gate_check.ts',
  },
  'selfHosted.origins': { kind: 'read', module: 'src/boot/ai_provider.ts' },
  'semanticCache.enabled': { kind: 'read', module: 'src/async/index.ts' },
  // R3 (D13-I3) MOVED THIS READ AND THIS GUARD CAUGHT IT, which is what the row is for. The chat
  // controller read `maxDistance` through `semanticSimilarityCeiling` and then carried the answer
  // in a local beside six others; `planSemanticCache` is the one decider now, so the read is in
  // the module that owns the decision. The field's consumer is where the DECISION is taken, not
  // where its consequence runs, which is the distinction the `handoffPerMinute` correction in this
  // file's docblock was about.
  // R4 (D13-I4). The operator's statement that their output transform or injection classifier does
  // not read the caller, which `decideSemanticCacheSharing` reads at the one place the sharing
  // ladder asks about the response pipeline.
  'semanticCache.acknowledgeCallerInvariantRedaction': {
    kind: 'read',
    module: 'src/cost/semantic_cache.ts',
  },
  'semanticCache.maxDistance': { kind: 'read', module: 'src/cost/semantic_cache.ts' },
  'semanticCache.maxIndexEntries': { kind: 'read', module: 'src/cost/semantic_cache.ts' },
  'semanticCache.ttlMs': { kind: 'read', module: 'src/async/idempotency.ts' },
  'timeoutMs': { kind: 'read', module: 'src/audit/ai_audit_replicator.ts' },
  'tools.acknowledgeUnauthorizedTools': { kind: 'read', module: 'src/tools/tool_gate.ts' },
  'tools.actionTools.enabled': { kind: 'read', module: 'src/tools/tool_gate.ts' },
  'tools.authorizeTool': { kind: 'read', module: 'src/tools/tool_gate.ts' },
  'tools.maxConcurrentPerTenant': { kind: 'read', module: 'src/chat/ai_chat_controller.ts' },
  'tools.maxRounds': { kind: 'read', module: 'src/tools/tool_loop.ts' },
  'tools.maxToolArgsChars': { kind: 'read', module: 'src/tools/tool_executor.ts' },
  'tools.maxToolCallsPerRequest': { kind: 'read', module: 'src/tools/tool_loop.ts' },
  'tools.maxToolResultChars': { kind: 'read', module: 'src/tools/tool_executor.ts' },
  'tools.maxToolsPerRound': { kind: 'read', module: 'src/tools/tool_loop.ts' },
  'tools.registry[].description': { kind: 'read', module: 'src/tools/tool_gate.ts' },
  'tools.registry[].handler': { kind: 'read', module: 'src/tools/tool_executor.ts' },
  'tools.registry[].mode': { kind: 'read', module: 'src/tools/tool_executor.ts' },
  'tools.registry[].name': { kind: 'read', module: 'src/tools/tool_executor.ts' },
  'tools.registry[].parseInput': { kind: 'read', module: 'src/tools/tool_input.ts' },
  'tools.registry[].requiresConfirmation': { kind: 'read', module: 'src/tools/tool_gate.ts' },
  'tools.registry[].summarizeArgs': { kind: 'read', module: 'src/tools/tool_gate.ts' },
  'tools.resolveTools': { kind: 'read', module: 'src/tools/tool_gate.ts' },
  'tools.surfaceToolArgs': { kind: 'read', module: 'src/tools/tool_loop.ts' },
  'tools.toolTimeoutMs': { kind: 'read', module: 'src/tools/tool_executor.ts' },
  'vision.maxImageBytes': { kind: 'read', module: 'src/images/image_gate.ts' },
  'vision.maxImageBytesPerRequest': { kind: 'read', module: 'src/images/image_gate.ts' },
  'vision.maxImagePixels': { kind: 'read', module: 'src/images/image_gate.ts' },
  'vision.maxImagePixelsPerRequest': { kind: 'read', module: 'src/images/image_gate.ts' },
  'vision.maxImagesPerRequest': { kind: 'read', module: 'src/extraction/ai_extract_controller.ts' },
  'vision.minImageLongEdgePx': { kind: 'read', module: 'src/images/image_gate.ts' },
  'vision.models': { kind: 'read', module: 'src/async/task_requirements.ts' },
  'vision.prepareTimeoutMs': { kind: 'read', module: 'src/images/image_gate.ts' },
  'vision.preparer.contractVersion': { kind: 'read', module: 'src/egress/ai_provider_registry.ts' },
  'vision.preparer.prepare': { kind: 'read', module: 'src/images/image_prepare.ts' },
  'vision.signatures[].match[].hex': { kind: 'read', module: 'src/images/image_gate.ts' },
  'vision.signatures[].match[].offset': { kind: 'read', module: 'src/audit/audit_chain_read.ts' },
  'vision.signatures[].mediaType': { kind: 'read', module: 'src/audit/audit_sinks.ts' },
}
