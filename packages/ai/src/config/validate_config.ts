import { AI_DERIVED_BOUND_RELATIONS, admittedChars, envelopeById } from './bound_relations.js'
import type { BoundRelationInputs, DerivedBoundRelation } from './bound_relations.js'
import { isIP } from 'node:net'
import { AI_CONFIG_KEY_SPECS } from './config_keys.generated.js'
import type { AiConfigBlock, KeySpec } from './config_blocks.js'
import { checkToolDefinition } from './tool_definition_shape.js'
import { isWholeByteHexClause } from './image_signature_shape.js'
import { resolveCompanionSettings } from './companion_settings.js'
import { AI_AUDIT_ANCHOR_MODES } from './constants.js'
import { resolveMaxRounds, resolveMaxToolsPerRound } from './tool_bounds.js'
import { FAILURE_POLICIES } from '@adonisjs-lasagna/sol/observability'
import { isInternalAddressLiteral, validateExternalHttpsUrl } from '@adonisjs-lasagna/sol/egress'
import type {
  AiConfig,
  AIComplianceConfig,
  Obligation,
  ObligationRequirement,
  RegulatoryProfile,
  AIAuditConfig,
  AICostConfig,
  AiSemanticCacheConfig,
  AIEmbeddingConfig,
  AIIngestionConfig,
  AIInjectionConfig,
  AIMemoryConfig,
  AIOutputDlpConfig,
  AIProviderCircuitConfig,
  AIProviderConfig,
  AIProviderName,
  AIResilienceConfig,
  AIRetrievalConfig,
  AISelfHostedConfig,
  AIImageSignatureClause,
  AIToolsConfig,
  AIVisionConfig,
  AIDocumentsConfig,
  AIExtractConfig,
  AIExtractPromptTurn,
  AIModelRouteConfig,
  AIModelsConfig,
  AITaskDeclaration,
  AICompanionConfig,
} from './define_config.js'
import {
  AI_DLP_ACTIONS,
  AI_DLP_DETECTORS,
  AI_MEMORY_ENCRYPTION_MODES,
  DEFAULT_AI_PROVIDER,
  DEFAULT_AI_SEMANTIC_INDEX_ENTRIES,
  DEFAULT_EMBEDDING_DIM,
  AI_SEMANTIC_INDEX_ROW_OVERHEAD_BYTES,
  MAX_AI_OUTPUT_OVERLAP_CHARS,
  MAX_AI_ANOMALY_THRESHOLD,
  MAX_AI_ANOMALY_WINDOW_MS,
  MAX_AI_HEARTBEAT_MS,
  MAX_AI_INGESTION_MAX_BYTES,
  MAX_AI_INGESTION_TIMEOUT_MS,
  MAX_AI_MAX_BATCH_CHUNKS,
  MAX_AI_MAX_CHUNK_CHARS,
  MAX_AI_MAX_CONTEXT_CHARS,
  MAX_AI_MAX_CONTEXT_ITEMS,
  MAX_AI_MAX_EMBEDDING_TOKENS,
  MAX_AI_MAX_METADATA_BYTES,
  MAX_AI_MAX_PROMPT_CHARS,
  MAX_AI_MAX_QUERY_CHARS,
  MAX_AI_MAX_TOKENS,
  MAX_AI_MEMORY_MAX_CHARS,
  MAX_AI_MEMORY_MAX_TURNS,
  MAX_AI_MEMORY_TTL_MS,
  MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS,
  MAX_AI_PROVIDER_CIRCUIT_SLOW_TTFB_MS,
  MAX_AI_RATE_LIMIT_REQUESTS,
  MAX_AI_RATE_LIMIT_WINDOW_SECONDS,
  MAX_AI_RETRIEVAL_MAX_LIMIT,
  MAX_AI_SEMANTIC_INDEX_ENTRIES,
  MAX_AI_TIMEOUT_MS,
  MAX_TOOL_DEFS,
  MAX_AI_CHARS_PER_TOKEN,
  MAX_AI_EXTRACT_PROMPT_CHARS,
  MAX_AI_EXTRACT_PROMPT_TURNS,
  MAX_AI_EXTRACT_REPAIR_ATTEMPTS,
  MAX_AI_MAX_EXTRACT_CHARS,
  AI_IDEMPOTENCY_MAX_BYTES,
  MAX_AI_OUTPUT_PARSE_TIMEOUT_MS,
  MAX_AI_IMAGE_PREPARE_TIMEOUT_MS,
  MAX_AI_MAX_IMAGE_BYTES,
  MAX_AI_MAX_IMAGE_BYTES_PER_REQUEST,
  MAX_AI_MAX_IMAGE_PIXELS,
  MAX_AI_MAX_IMAGE_PIXELS_PER_REQUEST,
  MAX_AI_MAX_IMAGES_PER_REQUEST,
  MAX_AI_MIN_IMAGE_LONG_EDGE_PX,
  MAX_AI_FIELD_PREDICATE_NAME_CHARS,
  MAX_AI_FIELD_PREDICATES,
  MAX_AI_MODEL_CATALOG_TIMEOUT_MS,
  MAX_AI_PREDICATE_TIMEOUT_MS,
  MAX_AI_REFERENCE_CONCURRENCY,
  MAX_AI_REFERENCES_PER_ANSWER,
  MAX_AI_REFERENCE_TIMEOUT_MS,
  MAX_AI_EXTRACT_REVIEW_RULES,
  MAX_AI_EXTRACT_REVIEW_RULE_NAME_CHARS,
  MAX_AI_REVIEW_TIMEOUT_MS,
  MAX_AI_TASK_NAME_CHARS,
  MAX_AI_COST_CURRENCY_CHARS,
  MAX_AI_COST_REQUEST_MICROS,
  MAX_AI_ACCESS_AUTHORIZER_TIMEOUT_MS,
  MAX_AI_INJECTION_CLASSIFIER_TIMEOUT_MS,
  MAX_AI_PRICE_BOOK_TIMEOUT_MS,
  MAX_AI_RESIDENCY_RESOLVER_TIMEOUT_MS,
  MAX_AI_PROVIDER_CIRCUIT_OPEN_MS,
  MAX_AI_PROVIDER_CIRCUIT_WINDOW_MS,
  MAX_AI_SELF_HOSTED_ORIGINS,
  MAX_AI_TOOL_ROUNDS,
  MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT,
  MAX_EMBEDDING_DIM,
  MAX_TOOL_ARGS_CHARS,
  MAX_TOOL_CALLS_PER_REQUEST,
  MAX_TOOL_RESULT_CHARS,
  MAX_TOOL_TIMEOUT_MS,
  MAX_TOOLS_PER_ROUND,
  MAX_AI_COMPANION_HANDOFF_PER_MINUTE,
  MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
  MAX_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE,
  MAX_AI_COMPANION_PAYLOAD_BYTES,
  MAX_AI_COMPANION_SESSION_TTL_MS,
  MAX_AI_COMPANION_STREAMS_PER_USER,
  MAX_AI_COMPANION_TOKEN_TTL_MS,
} from './constants.js'
import { compileExtractSchema } from '../extraction/extract_schema.js'
import { extractSchemaLeaves } from '../extraction/extract_audit.js'
import { traceWorstCaseChars } from '../extraction/derivation_trace.js'
import { admitSeamContract } from './seam_contract.js'
import { IMAGE_PREPARER_CONTRACT_VERSION } from './image_preparer.js'
import { DOCUMENT_PAGINATOR_CONTRACT_VERSION } from './document_paginator.js'
import {
  MAX_AI_BATCH_DOCUMENTS,
  MAX_AI_MAX_DOCUMENT_PAGES,
  MAX_AI_MAX_PAGE_CHARS,
  MAX_AI_MAX_DOCUMENT_CHARS,
  MAX_AI_DOCUMENT_PAGINATE_TIMEOUT_MS,
} from './constants.js'
import { OUTPUT_PARSER_CONTRACT_VERSION } from './output_parser.js'
import { REFERENCE_RESOLVER_CONTRACT_VERSION } from './reference_resolver.js'
import { FIELD_PREDICATE_CONTRACT_VERSION } from './field_predicate.js'
import { EXTRACT_REVIEW_CONTRACT_VERSION } from './review_rule.js'
import type { AIExtractReviewRule } from './review_rule.js'
import type { AIFieldPredicate } from './field_predicate.js'
import { AI_ROUTE_CRITERIA, MODEL_CATALOG_CONTRACT_VERSION } from './model_catalog.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import {
  AI_CAPABILITY_MANIFEST_VERSION,
  capabilityById,
  resolveCapabilityId,
  type CapabilityDescriptor,
} from '../compliance/capabilities.js'

/** The built-in providers that require a matching config block when allow-listed. */
const BUILTIN_PROVIDERS = ['claude', 'deepseek', 'kimi'] as const

/**
 * Ceiling for the HOST-CONFIGURABLE idempotency replay TTL (5 min).
 *
 * It used to say it bounded the post-purge residual-PII window, which was not true
 * once the review hold started writing a longer, package-chosen lifetime that no host
 * could see or configure. The window is bounded by `AI_MAX_RESIDUAL_TTL_MS`, which is
 * the maximum over every writer and the number the docs publish; this one bounds only
 * what an operator may ask for. Exported so an architectural spec can pin that the two
 * stay in the right order rather than drifting in files that never meet.
 */
export const MAX_IDEMPOTENCY_TTL_MS = 300_000
/**
 * Ceiling for the HOST-CONFIGURABLE semantic-cache TTL (5 min).
 *
 * The same number as {@link MAX_IDEMPOTENCY_TTL_MS} and for the same reason, not by
 * coincidence: both bound what an OPERATOR may ask for, and both sit under
 * `AI_MAX_RESIDUAL_TTL_MS`, which is the maximum over every writer and the number the
 * docs publish to a DPO. A semantic entry is a derived copy of one person's question
 * and another person's answer, so it is exactly the kind of residue that bound exists
 * to cap. Exported for the same architectural spec, which pins the ordering between
 * files that never meet.
 */
export const MAX_AI_SEMANTIC_CACHE_TTL_MS = 300_000
/** Ceiling for a single purge batch's statement_timeout (10 min). */
const MAX_PURGE_STATEMENT_TIMEOUT_MS = 600_000
/** Ceiling for the host `applicableProfiles` deadline (30s), so a resolver cannot hold a request open. */
const MAX_POLICY_RESOLVER_TIMEOUT_MS = 30_000
/**
 * Bounds on the profile set. The whole set is walked on the hot path of every chat,
 * embed and retrieve, so it is bounded here rather than trusted to be sensible. These
 * are roomy enough that no honest policy hits them and tight enough that a config
 * generated by a loop that ran away fails at boot rather than at p99.
 */
const MAX_REGULATORY_PROFILES = 64
const MAX_OBLIGATIONS_PER_PROFILE = 512

/**
 * Ceiling on what one obligation may require, B1's. The same number and the same argument as
 * `MAX_TASK_REQUIREMENTS` below: past this, a requirement list is a capability id with extra
 * steps. Module-local for the reason the two above it are, which the invariant admits in those
 * words: a ceiling may be module local.
 */
const MAX_AI_OBLIGATION_REQUIREMENTS = 16

/**
 * Ceiling on a capability parameter declared `positive-int`, B1's. These are host thresholds
 * inside an obligation and the library cannot know what any one of them means, so the bound is
 * the same shape as the profile-set bounds above: roomy enough that no honest policy hits it,
 * tight enough that a config generated by a loop that ran away fails at boot rather than at p99.
 */
const MAX_AI_CAPABILITY_PARAM_INT = 1_000_000

/**
 * Ceiling on a regulatory profile's manifest version, B1's, and it IS the library's own manifest
 * version rather than a number somebody chose. It cannot live in `constants.ts`, because importing
 * `compliance/capabilities.js` there would put a compliance edge in the leaf every other module
 * reads for a number, and it exists at all because the rule wants a `MAX_*` identifier rather than
 * a bare one: the ceiling and the reason for it are the same value, named twice.
 */
const MAX_AI_PROFILE_MANIFEST_VERSION = AI_CAPABILITY_MANIFEST_VERSION

/**
 * The single reject choke for config validation: every branch routes through
 * here so the `guard.ai_config_invalid` emission cannot drift from the throw
 * (one emit point instead of one per message). Config-phase trips usually have
 * no wired emitter yet, so the dispatch lands in the counted no_emitter drop;
 * the loud boot abort is the operator-facing signal.
 */
function fail(message: string): never {
  emitAiGuardEvent('guard.ai_config_invalid', {
    metadata: { reason: message.slice(0, AI_GUARD_METADATA_MAX_CHARS) },
  })
  throw new Error(message)
}

/**
 * The public face of the {@link fail} config-invalid choke, so the provider's
 * boot-time crypto-peer check (which needs container access this pure validator lacks)
 * routes a fail-closed abort through the SAME `guard.ai_config_invalid` emission + throw
 * instead of a parallel one that could drift.
 */
export function failAiConfig(message: string): never {
  return fail(message)
}

/**
 * The one unknown-key walk, over the generated list of the block it is given.
 *
 * B3 (D10-I3). This replaces eight hand-copied walks against seven hand-written lists. All seven
 * were correct at `b4f1f64`, measured key by key in both directions, so what shipped wrong was
 * never a list: it was that eleven further nested blocks had no walk at all, and that coverage was
 * whatever the last author remembered. `AI_CONFIG_KEY_SPECS` is read off the declarations with
 * heritage resolved, so `embedding` carries the five fields `AIProviderConfig` contributes and a
 * walk over it does not refuse every valid embedding config.
 *
 * An `open` block returns having refused nothing, and that is a decision rather than an omission:
 * its keys are the host's to choose, the generator computed that from an index signature, and the
 * `reason` it carries is the declaration that made it so. `compliance.…requires[].params` is one
 * of those, and the capability-parameter walk that judges it against the DESCRIPTOR it names is a
 * different control in a different place, which stays.
 *
 * `note.advertised` defaults to the accepted list and diverges at exactly one call site, the top
 * level. `preset` is accepted there, because a host that writes `{ preset: undefined }` gets the
 * same object back from `defineAiConfig` with the key still on it, and it is nevertheless the one
 * key that has to be GONE by the time anything validates. Advertising it in a message emitted by
 * the very function that refuses it two checks earlier sends an operator off to add the key and
 * earn a second boot abort from the same call.
 *
 * `note.consequence` is the one thing the collapse would otherwise have thrown away. The eight
 * walks shared an opening sentence and each ended in a different clause saying what a typo in THAT
 * block costs, and five of those clauses are the most useful words in the message: a typo in
 * `companion` turns a bound off on the one surface a request reaches without the host's auth
 * chain. The key list is generated and the prose is not, which is the right division: a block
 * whose typo has a consequence worth naming names it, and the other forty-nine get the general
 * sentence rather than a clause somebody invented to fill the parameter.
 */
function assertKnownKeys(
  path: string,
  value: object,
  spec: KeySpec,
  note?: { readonly advertised?: readonly string[]; readonly consequence?: string }
): void {
  if (spec.kind === 'open') return
  const advertised = note?.advertised ?? spec.keys
  const consequence =
    note?.consequence ??
    'leaves the option it was meant to set at its default with nothing to say so'
  for (const key of Object.keys(value)) {
    if (!spec.keys.includes(key)) {
      fail(
        `[ai] ${path}.${key} is not a known option (accepts: ${advertised.join(', ')}). ` +
          `An unknown key is a typo more often than an extension, and a typo here ${consequence}.`
      )
    }
  }
}

/** The generated list for a block, narrowed to the closed case for the rare caller that needs keys. */
function acceptedKeysOf(block: AiConfigBlock): readonly string[] {
  const spec = AI_CONFIG_KEY_SPECS[block]
  return spec.kind === 'closed' ? spec.keys : []
}

/**
 * Eager, pure validation of the `ai` config block so a bad shape fails at boot
 * (in `AiProvider.boot`) rather than at the first stream. `undefined` passes (the
 * block is optional); only a present-but-wrong shape throws. Kept off the public
 * barrel intent-wise but exported so the provider and its unit specs can call it.
 * Mirrors reporting's `assertReportingConfig`.
 */
export function assertAiConfig(config: AiConfig | undefined): void {
  if (config === undefined || config === null) return
  if (typeof config !== 'object') {
    fail('[ai] config.ai must be an object')
  }

  // A `preset` still here means `defineAiConfig` never saw this object, because
  // expanding a preset is what removes the key. Refusing is the whole reason the
  // expansion removes it: the alternative is a deployment whose config file names
  // controls that are not on, which nothing downstream can tell apart from a host
  // that never asked for them.
  if (config.preset !== undefined) {
    fail(
      `[ai] config.ai.preset reached boot validation unresolved, so nothing it names is in ` +
        `effect. A preset is expanded where the config is authored: wrap the ai block in ` +
        `defineAiConfig({ ... }) from '@adonisjs-lasagna/ai'.`
    )
  }

  assertKnownKeys('config.ai', config, AI_CONFIG_KEY_SPECS.root, {
    advertised: acceptedKeysOf('root').filter((key) => key !== 'preset'),
  })

  // Validated before anything that reads an endpoint, because every `baseUrl` is
  // judged against it: a provider block may be plain HTTP only when its origin is
  // one the operator declared here.
  const selfHosted = assertSelfHostedConfig(config.selfHosted)

  assertAllowedProviders(config.allowedProviders)
  const allowed = new Set<AIProviderName>(config.allowedProviders)

  const effectiveDefault = config.defaultProvider ?? DEFAULT_AI_PROVIDER
  if (!allowed.has(effectiveDefault)) {
    fail(
      `[ai] defaultProvider "${effectiveDefault}" is not in allowedProviders ` +
        `(${config.allowedProviders.join(', ')}); allow-list it or pick another default`
    )
  }

  for (const name of BUILTIN_PROVIDERS) {
    if (allowed.has(name)) {
      assertProviderBlock(name, config[name], selfHosted)
    }
  }

  assertBoundedInteger('heartbeatMs', config.heartbeatMs, MAX_AI_HEARTBEAT_MS)
  assertBoundedInteger('timeoutMs', config.timeoutMs, MAX_AI_TIMEOUT_MS)
  assertBoundedInteger('maxTokens', config.maxTokens, MAX_AI_MAX_TOKENS)
  // Cap the idempotency TTL: a completed response's raw
  // frames are PII and only become UNREACHABLE (not deleted) on a purge, self-reaped
  // at this TTL. Keeping it short bounds that post-purge residual window.
  assertBoundedInteger('idempotencyTtlMs', config.idempotencyTtlMs, MAX_IDEMPOTENCY_TTL_MS)
  assertBoundedInteger('maxPromptChars', config.maxPromptChars, MAX_AI_MAX_PROMPT_CHARS)
  // The per-batch purge statement timeout: a positive integer, bounded so a
  // fat-finger cannot make a batch effectively unbounded; `SET LOCAL 0` (no timeout)
  // is rejected by the positive-integer floor.
  assertBoundedInteger(
    'purgeStatementTimeoutMs',
    config.purgeStatementTimeoutMs,
    MAX_PURGE_STATEMENT_TIMEOUT_MS
  )
  assertResidencyConfig(config.residency)
  assertBoundedInteger(
    'residencyResolverTimeoutMs',
    config.residencyResolverTimeoutMs,
    MAX_AI_RESIDENCY_RESOLVER_TIMEOUT_MS
  )
  assertBoundedInteger(
    'accessAuthorizerTimeoutMs',
    config.accessAuthorizerTimeoutMs,
    MAX_AI_ACCESS_AUTHORIZER_TIMEOUT_MS
  )

  assertHostSeam('authorizeAIAccess', config.authorizeAIAccess, '(ctx, tenant) => boolean')
  if (
    config.acknowledgeNoMembershipGate !== undefined &&
    typeof config.acknowledgeNoMembershipGate !== 'boolean'
  ) {
    fail('[ai] config.ai.acknowledgeNoMembershipGate, when set, must be a boolean')
  }
  if (
    config.acknowledgeUnattributedPurge !== undefined &&
    typeof config.acknowledgeUnattributedPurge !== 'boolean'
  ) {
    fail('[ai] config.ai.acknowledgeUnattributedPurge, when set, must be a boolean')
  }
  if (
    config.acknowledgeSinglePodIdempotency !== undefined &&
    typeof config.acknowledgeSinglePodIdempotency !== 'boolean'
  ) {
    fail('[ai] config.ai.acknowledgeSinglePodIdempotency, when set, must be a boolean')
  }
  if (config.resolvePrincipal !== undefined && typeof config.resolvePrincipal !== 'function') {
    fail('[ai] config.ai.resolvePrincipal, when set, must be a function (ctx) => principal')
  }
  if (config.redactOutput !== undefined && typeof config.redactOutput !== 'function') {
    fail(
      '[ai] config.ai.redactOutput, when set, must be a function (ctx, tenant, chunk) => string | null'
    )
  }
  assertOutputDlpConfig(config.outputDlp)
  assertVisionConfig(config.vision)
  assertDocumentsConfig(config.documents)
  assertCompanionConfig(config.companion)
  assertExtractConfig(config.extract)
  assertModelsConfig(config.models)
  assertOneVisionDeclaration(config)
  if (
    config.acknowledgeUnbudgetedAiTokens !== undefined &&
    typeof config.acknowledgeUnbudgetedAiTokens !== 'boolean'
  ) {
    fail('[ai] config.ai.acknowledgeUnbudgetedAiTokens, when set, must be a boolean')
  }
  if (
    config.acknowledgeUnscopedRetrieval !== undefined &&
    typeof config.acknowledgeUnscopedRetrieval !== 'boolean'
  ) {
    fail('[ai] config.ai.acknowledgeUnscopedRetrieval, when set, must be a boolean')
  }
  assertRateLimit(config.rateLimit)
  assertEmbeddingConfig(config.embedding, selfHosted)
  assertInjectionConfig(config.injection)
  assertRetrievalConfig(config.retrieval)
  assertMemoryConfig(config.memory)
  assertAuditConfig(config.audit)
  assertResilienceConfig(config.resilience)
  assertProviderCircuitConfig(config.providerCircuit)
  assertCostConfig(config.cost)
  assertSemanticCacheConfig(config.semanticCache, config.embedding)
  assertToolsConfig(config.tools)
  assertComplianceConfig(config.compliance)
  if (
    config.acknowledgeInertSimilarityTier !== undefined &&
    typeof config.acknowledgeInertSimilarityTier !== 'boolean'
  ) {
    fail('[ai] config.ai.acknowledgeInertSimilarityTier, when set, must be a boolean')
  }
  // B2 (D10-I2): THE RELATIONS, AFTER EVERY BLOCK AND ON RESOLVED VALUES, which is the only place
  // they can be evaluated. Two of the three cross blocks that never see each other,
  // `assertEmbeddingConfig` running above and `assertCostConfig` below it, and all three are about
  // numbers a host did not necessarily write: a resolved default is a value, and
  // `{ maxLimit: 5 }` with `defaultLimit` unset is the pair that breaks. This is the discipline
  // `assertCompanionConfig` already states for its two cross-field rules, applied to a table
  // instead of to two `if`s.
  assertDerivedBoundRelations(config)
}

/**
 * Every relation in `AI_DERIVED_BOUND_RELATIONS` that the post-block pass owns, in table order.
 *
 * The switch is TOTAL over `kind` and that is the mechanism rather than the style: a fourth kind
 * of relation does not compile here until somebody says what the boot pass does with it, which is
 * the failure mode a table of optional callbacks has. The `envelope` arm does nothing on purpose
 * and says why: those three are evaluated inside `assertExtractConfig`, where the compiled schema
 * and the host's rule names are in hand, and nothing out here has them.
 */
function assertDerivedBoundRelations(config: BoundRelationInputs): void {
  for (const relation of AI_DERIVED_BOUND_RELATIONS) {
    const refusal = boundRelationRefusal(relation, config)
    if (refusal !== null) fail(refusal)
  }
}

/**
 * Why one relation refuses this configuration, or `null`.
 *
 * It RETURNS the message rather than calling `fail` inside the switch, so every arm ends in a
 * value and the compiler can see the switch is exhaustive. The first version called `fail` in each
 * arm, which typechecks because `fail` returns `never` and then needs an eslint suppression per
 * case to quiet `no-fallthrough`: three suppressions to work around a shape that was avoidable.
 */
function boundRelationRefusal(
  relation: DerivedBoundRelation,
  config: BoundRelationInputs
): string | null {
  switch (relation.kind) {
    case 'envelope':
      return null
    case 'ordering': {
      const { lower, upper } = relation.resolve(config)
      if (lower <= upper) return null
      return (
        `[ai] ${relation.lower} resolves to ${lower} and ${relation.upper} to ${upper}: ` +
        relation.why
      )
    }
    case 'derivation': {
      const { declared, implied } = relation.resolve(config)
      if (declared >= implied) return null
      return (
        `[ai] ${relation.configured} resolves to ${declared} and ` +
        `${relation.from.join(' over ')} imply ${implied}: ${relation.why}`
      )
    }
    case 'requires-block': {
      const { set, present, acknowledged } = relation.resolve(config)
      if (!set || present || acknowledged) return null
      return (
        `[ai] ${relation.configured} is set and ${relation.requires} is absent: ` +
        `${relation.why}. Set ${relation.acknowledgement}: true to accept the inert posture.`
      )
    }
  }
}

/**
 * Capability negotiation, and it is fail-closed.
 *
 * A profile that references an unknown or misspelled capability id aborts boot. You
 * can never silently believe you are compliant, which is the failure this whole wave
 * exists to prevent: an unenforced control that reads as enforced in a report is worse
 * than an absent one, because somebody trusted it.
 *
 * The same rule gives the upgrade story. A profile authored against a NEWER manifest
 * than the running library is refused, because the library cannot enforce what it does
 * not have; an OLDER one is accepted, because ids are additive-only and never
 * repurposed. Skew is therefore explicit and directional rather than partial.
 *
 * Shape only, per the house rule: `applicableProfiles` gets a `typeof` check here and
 * its RETURN value is guaranteed at request time, where a wrong shape is a refusal.
 */
function assertComplianceConfig(compliance: AIComplianceConfig | undefined): void {
  if (compliance === undefined) return
  const at = '[ai] config.ai.compliance'
  if (typeof compliance !== 'object' || compliance === null) {
    fail(`${at}, when set, must be an object`)
  }
  assertKnownKeys('config.ai.compliance', compliance, AI_CONFIG_KEY_SPECS.compliance)
  if (typeof compliance.applicableProfiles !== 'function') {
    fail(`${at}.applicableProfiles is required and must be a function (tenant, ctx) => string[]`)
  }
  if (compliance.now !== undefined && typeof compliance.now !== 'function') {
    fail(`${at}.now, when set, must be a function () => Date`)
  }
  assertBoundedInteger(
    'compliance.resolverTimeoutMs',
    compliance.resolverTimeoutMs,
    MAX_POLICY_RESOLVER_TIMEOUT_MS
  )
  if (!Array.isArray(compliance.profiles)) {
    fail(`${at}.profiles is required and must be an array of regulatory profiles`)
  }
  if (compliance.profiles.length > MAX_REGULATORY_PROFILES) {
    fail(
      `${at}.profiles must hold at most ${MAX_REGULATORY_PROFILES} profiles ` +
        `(got ${compliance.profiles.length}); the set is walked per request, so it is bounded on purpose`
    )
  }
  const profileIds = new Set<string>()
  compliance.profiles.forEach((profile, index) => {
    assertProfile(profile, `${at}.profiles[${index}]`, profileIds)
  })
}

function assertProfile(profile: RegulatoryProfile, at: string, seen: Set<string>): void {
  if (typeof profile !== 'object' || profile === null) {
    fail(`${at} must be a regulatory profile object`)
  }
  assertKnownKeys(at, profile, AI_CONFIG_KEY_SPECS['compliance.profiles[]'])
  if (typeof profile.id !== 'string' || profile.id.length === 0) {
    fail(`${at}.id must be a non-empty string`)
  }
  if (seen.has(profile.id)) {
    fail(`${at}.id "${profile.id}" is declared twice; profile ids must be unique`)
  }
  seen.add(profile.id)
  // B1, and it CORRECTS THE DOCUMENT: `13-config-boot.md` lists this field as ceiling-less and
  // says the review missed it. The branch below has refused a version newer than the library
  // publishes since the field existed, so it has been bounded at 3 all along; what it lacked was
  // a floor expressed through a helper.
  //
  // THE TOO-NEW REFUSAL GOES FIRST AND A SPEC IS WHY. Written the other way round, the range
  // helper fires on a version of 4 with "must be an integer between 1 and 3", and the case
  // titled "a profile authored against a NEWER manifest is refused" went red: the remedy for that
  // configuration is "upgrade the satellite", the message names the version this build
  // implements, and a range refusal says neither. So the specific refusal is consulted before the
  // general one, and the helper is left holding the floor and the shape, which is what it was
  // added for.
  if (profile.manifestVersion > AI_CAPABILITY_MANIFEST_VERSION) {
    fail(
      `${at} (${profile.id}) was authored against capability manifest v${profile.manifestVersion}, but this ` +
        `library publishes v${AI_CAPABILITY_MANIFEST_VERSION}. Refusing rather than partially enforcing it: ` +
        'upgrade @adonisjs-lasagna/ai, or author the profile against the version you run.'
    )
  }
  assertRange(
    `${at.replace('[ai] config.ai.', '')} (${profile.id}).manifestVersion`,
    profile.manifestVersion,
    1,
    MAX_AI_PROFILE_MANIFEST_VERSION
  )
  if (!Array.isArray(profile.obligations) || profile.obligations.length === 0) {
    fail(`${at} (${profile.id}).obligations must be a non-empty array`)
  }
  if (profile.obligations.length > MAX_OBLIGATIONS_PER_PROFILE) {
    fail(
      `${at} (${profile.id}).obligations must hold at most ${MAX_OBLIGATIONS_PER_PROFILE} entries ` +
        `(got ${profile.obligations.length})`
    )
  }
  const obligationIds = new Set<string>()
  profile.obligations.forEach((obligation, index) => {
    assertObligation(obligation, `${at} (${profile.id}).obligations[${index}]`, obligationIds)
  })
}

function assertObligation(obligation: Obligation, at: string, seen: Set<string>): void {
  if (typeof obligation !== 'object' || obligation === null) {
    fail(`${at} must be an obligation object`)
  }
  assertKnownKeys(at, obligation, AI_CONFIG_KEY_SPECS['compliance.profiles[].obligations[]'])
  for (const key of ['id', 'framework', 'citation', 'title'] as const) {
    if (typeof obligation[key] !== 'string' || obligation[key].length === 0) {
      fail(`${at}.${key} must be a non-empty string`)
    }
  }
  if (seen.has(obligation.id)) {
    fail(
      `${at}.id "${obligation.id}" is declared twice in this profile; obligation ids must be unique`
    )
  }
  seen.add(obligation.id)
  // The framework token is split on ':' by the kernel's report filter, so a framework
  // carrying one would silently land under a different filter than the author wrote.
  if (obligation.framework.includes(':')) {
    fail(
      `${at}.framework "${obligation.framework}" must not contain ':'; the framework and the citation are ` +
        'joined into the <framework>:<citation> report token, and a colon here would split it in the wrong place'
    )
  }
  if (
    obligation.severity !== undefined &&
    obligation.severity !== 'mandatory' &&
    obligation.severity !== 'advisory'
  ) {
    fail(`${at}.severity, when set, must be 'mandatory' or 'advisory'`)
  }
  const from = assertIsoDate(obligation.effectiveFrom, `${at}.effectiveFrom`)
  const until = assertIsoDate(obligation.effectiveUntil, `${at}.effectiveUntil`)
  if (from !== undefined && until !== undefined && from >= until) {
    fail(
      `${at} has effectiveFrom (${obligation.effectiveFrom}) at or after effectiveUntil ` +
        `(${obligation.effectiveUntil}); the window is half-open [from, until) so it would never be in force`
    )
  }
  if (!Array.isArray(obligation.requires) || obligation.requires.length === 0) {
    fail(
      `${at}.requires must be a non-empty array; an obligation that requires nothing enforces nothing ` +
        'and would report as satisfied without anything having been checked'
    )
  }
  assertBoundedList(
    `${at.replace('[ai] config.ai.', '')}.requires`,
    obligation.requires,
    MAX_AI_OBLIGATION_REQUIREMENTS
  )
  // The refusal `models.tasks.requires` already had, for the reason it gives there: a duplicate
  // is harmless to match and a sign the list was edited twice, so it is named rather than
  // deduplicated, because silently fixing a host's config is how a reader ends up believing the
  // file says something it does not.
  const capabilities = obligation.requires.map((requirement) =>
    typeof requirement === 'object' && requirement !== null
      ? String((requirement as { capability?: unknown }).capability)
      : String(requirement)
  )
  if (new Set(capabilities).size !== capabilities.length) {
    fail(`${at}.requires names the same capability twice`)
  }
  obligation.requires.forEach((requirement, index) => {
    assertRequirement(requirement, `${at}.requires[${index}]`)
  })
}

function assertRequirement(requirement: ObligationRequirement, at: string): void {
  if (typeof requirement !== 'object' || requirement === null) {
    fail(`${at} must be an object { capability, params? }`)
  }
  assertKnownKeys(
    at,
    requirement,
    AI_CONFIG_KEY_SPECS['compliance.profiles[].obligations[].requires[]']
  )
  if (typeof requirement.capability !== 'string' || requirement.capability.length === 0) {
    fail(`${at}.capability must be a non-empty string`)
  }
  const resolved = resolveCapabilityId(requirement.capability)
  if (!resolved) {
    fail(
      `${at}.capability "${requirement.capability}" is not published by capability manifest ` +
        `v${AI_CAPABILITY_MANIFEST_VERSION}. Run \`node ace tenant:ai:compliance:capabilities\` to see ` +
        'every id this library can enforce or attest to, with the parameters each accepts.'
    )
  }
  const descriptor = capabilityById(resolved.id)
  if (!descriptor) {
    fail(`${at}.capability "${requirement.capability}" resolved to an id with no descriptor`)
  }
  const params = requirement.params
  if (
    params !== undefined &&
    (typeof params !== 'object' || params === null || Array.isArray(params))
  ) {
    fail(`${at}.params, when set, must be an object`)
  }
  assertCapabilityParams(descriptor, params ?? {}, at)
}

/** Validate an obligation's parameters against the descriptor's declared shape. */
function assertCapabilityParams(
  descriptor: CapabilityDescriptor,
  params: Readonly<Record<string, unknown>>,
  at: string
): void {
  for (const [name, spec] of Object.entries(descriptor.params)) {
    const value = params[name]
    if (value === undefined) {
      if (spec.required) {
        fail(`${at}.params.${name} is required by capability ${descriptor.id} (${spec.describe})`)
      }
      continue
    }
    if (spec.type === 'string' && (typeof value !== 'string' || value.length === 0)) {
      fail(`${at}.params.${name} must be a non-empty string`)
    }
    if (spec.type === 'positive-int') {
      // Unbounded until B1, and the review missed it too: these are host thresholds inside an
      // obligation, walked on the hot path of every chat, embed and retrieve.
      assertBoundedInteger(
        `${at.replace('[ai] config.ai.', '')}.params.${name}`,
        value,
        MAX_AI_CAPABILITY_PARAM_INT,
        `capability ${descriptor.id} declares it positive-int (${spec.describe})`
      )
    }
    if (spec.type === 'string-list') {
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || v.length === 0)) {
        fail(`${at}.params.${name} must be an array of non-empty strings`)
      }
      if (value.length === 0) {
        fail(
          `${at}.params.${name} must not be empty; an empty allow-list refuses every request, so if that ` +
            'is the intent say it with egress.provider.local_only instead of by omission'
        )
      }
    }
  }
  // An unknown parameter is a typo more often than an extension, and a typo in a
  // threshold silently changes what is enforced. Naming it is cheap; ignoring it is not.
  for (const name of Object.keys(params)) {
    if (!(name in descriptor.params)) {
      const known = Object.keys(descriptor.params)
      fail(
        `${at}.params.${name} is not a parameter of capability ${descriptor.id} ` +
          `(accepts: ${known.length > 0 ? known.join(', ') : 'none'})`
      )
    }
  }
}

/** A parseable ISO date, returned as epoch ms so the caller can compare a window. */
function assertIsoDate(value: string | undefined, at: string): number | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length === 0) {
    fail(`${at}, when set, must be an ISO date string`)
  }
  const parsed = Date.parse(value)
  // `Date.parse` answers NaN for a string it cannot read, so this is what the line means.
  // `Number.isFinite` was the long way round to the same answer, and it put a numeric-admission
  // predicate in a function whose subject is a date, which is the one thing B1's scan is about.
  if (Number.isNaN(parsed)) {
    fail(`${at} "${value}" is not a parseable ISO date`)
  }
  return parsed
}

/**
 * The built-in output detectors, when present.
 *
 * Every detector name is checked against the closed vocabulary and the failure
 * NAMES the offending entry. That specificity is the whole value of validating
 * here: a mistyped detector in a list of five would otherwise be a control the
 * operator believes is running and is not, which is strictly worse than having
 * never configured it. Silently ignoring an unknown name would be the same
 * failure wearing a nicer face.
 *
 * `detectors` is required and may be empty. An empty list is a legitimate
 * posture (the block present, every detector off, `overlapChars` still tuned for
 * the host's own `redactOutput` hook) and it says so out loud, which a missing
 * key does not.
 */
function assertOutputDlpConfig(dlp: AIOutputDlpConfig | undefined): void {
  if (dlp === undefined) return
  if (typeof dlp !== 'object' || dlp === null) {
    fail('[ai] config.ai.outputDlp, when set, must be an object')
  }
  assertKnownKeys('config.ai.outputDlp', dlp, AI_CONFIG_KEY_SPECS.outputDlp)
  if (!Array.isArray(dlp.detectors)) {
    fail(
      `[ai] config.ai.outputDlp.detectors must be an array of detector names ` +
        `(${AI_DLP_DETECTORS.join(', ')}); an empty array is valid and means none run`
    )
  }
  for (const detector of dlp.detectors) {
    if (!(AI_DLP_DETECTORS as readonly string[]).includes(detector)) {
      fail(
        `[ai] config.ai.outputDlp.detectors contains "${String(detector)}", which is not a ` +
          `built-in detector. Valid names: ${AI_DLP_DETECTORS.join(', ')}. A detector ships ` +
          `built-in only when a match is decidable by a checksum or a structural parse; ` +
          `anything else belongs in config.ai.redactOutput.`
      )
    }
  }
  if (dlp.onMatch !== undefined && !(AI_DLP_ACTIONS as readonly string[]).includes(dlp.onMatch)) {
    fail(
      `[ai] config.ai.outputDlp.onMatch must be one of ${AI_DLP_ACTIONS.join(' | ')} ` +
        `(default 'block'); 'observe' is the rollout mode that counts without enforcing`
    )
  }
  // Zero is a real value here, meaning no retained tail, which is why this is the range helper
  // and not the positive-integer one.
  assertRange(
    'outputDlp.overlapChars',
    dlp.overlapChars,
    0,
    MAX_AI_OUTPUT_OVERLAP_CHARS,
    'the retained tail is held in process memory for the life of a stream, so its ceiling is ' +
      'not a host judgement call'
  )
}

/**
 * The companion block, when present.
 *
 * Two of these checks are cross-field, and both refuse a configuration that would
 * be discovered only by a person holding a phone. A token that outlives its session
 * is a credential addressing a key that is already gone; a session that outlives the
 * published retention bound is a promise this package has told operators it keeps.
 *
 * ITS KEY LIST WAS THE ONE NESTED LIST ANYTHING HELD, and the hole it was written for is worth
 * keeping after B3 generated them all. `COMPANION_KEYS` was exported and compared to nothing until
 * P1, so it agreed with itself by construction: adding `handoffPerTenantPerMinute` to
 * `AICompanionConfig` and forgetting the list would have refused the boot of every host that set
 * the new field, with the message "is not a known option", and the only thing that could have
 * noticed is a host. That failure mode is now unspellable in either direction for all fifty-four
 * blocks rather than checked for one.
 */
function assertCompanionConfig(companion: AICompanionConfig | undefined): void {
  if (companion === undefined) return
  if (typeof companion !== 'object' || companion === null) {
    fail('[ai] config.ai.companion, when set, must be an object')
  }
  assertKnownKeys('config.ai.companion', companion, AI_CONFIG_KEY_SPECS.companion, {
    consequence: 'turns a bound off on the one surface a request reaches without your auth chain',
  })
  if (companion.enabled !== undefined && typeof companion.enabled !== 'boolean') {
    fail('[ai] config.ai.companion.enabled, when set, must be a boolean')
  }
  if (
    companion.authorizeHandoff !== undefined &&
    typeof companion.authorizeHandoff !== 'function'
  ) {
    fail(
      '[ai] config.ai.companion.authorizeHandoff, when set, must be a function ' +
        '({ ctx, tenant, sessionId, principalHash, mediaType, byteLength, signal }) => boolean'
    )
  }
  if (
    companion.acknowledgeNoCompanionGate !== undefined &&
    typeof companion.acknowledgeNoCompanionGate !== 'boolean'
  ) {
    fail('[ai] config.ai.companion.acknowledgeNoCompanionGate, when set, must be a boolean')
  }
  if (companion.acceptedMediaTypes !== undefined) {
    if (!Array.isArray(companion.acceptedMediaTypes)) {
      fail('[ai] config.ai.companion.acceptedMediaTypes, when set, must be an array of strings')
    }
    for (const entry of companion.acceptedMediaTypes) {
      if (typeof entry !== 'string' || entry.trim().length === 0) {
        fail('[ai] config.ai.companion.acceptedMediaTypes entries must be non-empty strings')
      }
    }
  }

  assertBoundedInteger(
    'companion.sessionTtlMs',
    companion.sessionTtlMs,
    MAX_AI_COMPANION_SESSION_TTL_MS
  )
  assertBoundedInteger('companion.tokenTtlMs', companion.tokenTtlMs, MAX_AI_COMPANION_TOKEN_TTL_MS)
  assertBoundedInteger(
    'companion.maxStreamsPerUser',
    companion.maxStreamsPerUser,
    MAX_AI_COMPANION_STREAMS_PER_USER
  )
  assertBoundedInteger(
    'companion.payloadMaxBytes',
    companion.payloadMaxBytes,
    MAX_AI_COMPANION_PAYLOAD_BYTES
  )
  assertBoundedInteger(
    'companion.handoffPerMinute',
    companion.handoffPerMinute,
    MAX_AI_COMPANION_HANDOFF_PER_MINUTE
  )
  assertBoundedInteger(
    'companion.handoffPerTenantPerMinute',
    companion.handoffPerTenantPerMinute,
    MAX_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE
  )
  assertBoundedInteger(
    'companion.attachPerUserPerMinute',
    companion.attachPerUserPerMinute,
    MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE
  )

  // The cross-field rule, checked against the RESOLVED values rather than the declared ones, so a
  // host that sets only one of the two is judged on what will actually run. A token is a
  // capability to write into a session; outliving it means the phone gets a refusal it cannot act
  // on, minutes after the desk said the pairing was live.
  //
  // RESOLVED BY THE ONE RESOLVER, which is the repair rather than a tidy. These two lines read
  // `companion.sessionTtlMs ?? DEFAULT_AI_COMPANION_SESSION_TTL_MS` and its twin, a third and
  // fourth reading of bounds `resolveCompanionSettings` already folds, and the third instance of
  // the class nobody filed: a `??` beside a `DEFAULT_AI_COMPANION_*` constant is how two readers
  // of one fact drift apart, because the clamp lives in one of them and not the other. The
  // THIS CHANGE IS BEHAVIOUR-NEUTRAL AND THE REASON IS WORTH THE LINE, because the first version
  // of this comment claimed otherwise and was wrong. It argued that the old pair applied no
  // ceiling, so a host above `MAX_AI_COMPANION_SESSION_TTL_MS` would be judged on the number it
  // wrote while the request path ran on the clamped one. It cannot happen: the five
  // `assertBoundedInteger` calls above refuse any value that is not a positive integer within its
  // ceiling, so every config that reaches this line has declared and resolved values that are
  // equal by construction, and the clamp has nothing left to do. What this buys is therefore the
  // single-resolver property and not a repaired comparison, which is the honest reading and the
  // one the guard enforces.
  //
  // Importing the resolver is permitted and nothing heavier is: this file calls itself eager, pure
  // validation and is reached from `config_preset.ts` and the public barrel, which means from a
  // host's configuration file at boot. `check-ai-validate-config-is-leaf.mjs` is what keeps that
  // true, because the regression is an import and not a statement.
  const bounds = resolveCompanionSettings(companion)
  if (bounds.tokenTtlMs >= bounds.sessionTtlMs) {
    fail(
      `[ai] config.ai.companion.tokenTtlMs resolves to ${bounds.tokenTtlMs} and the session ` +
        `lives ${bounds.sessionTtlMs}. A pairing token that outlives its session addresses a key ` +
        `that is already gone, so every late handoff is refused after the phone has taken the ` +
        `photograph. Lower tokenTtlMs, or raise sessionTtlMs.`
    )
  }

  // The second cross-field rule, P1's, and it refuses a number that can never be reached rather
  // than a dangerous one. The two handoff buckets are consulted in series: the tenant's first, then
  // the session's, so the effective per-session rate is the lesser of the two. A host that sets
  // `handoffPerMinute: 50` against a `handoffPerTenantPerMinute: 10` has written a per-session
  // allowance the tenant ceiling makes unreachable, which is not a security problem and IS a
  // configuration whose author believed something false about it. It is read off the resolver for
  // the same reason the rule above is: what runs is what this judges.
  if (bounds.handoffPerMinute > bounds.handoffPerTenantPerMinute) {
    fail(
      `[ai] config.ai.companion.handoffPerMinute resolves to ${bounds.handoffPerMinute} and ` +
        `config.ai.companion.handoffPerTenantPerMinute to ${bounds.handoffPerTenantPerMinute}. ` +
        `The tenant-wide bucket is consulted first, so the per-session allowance can never exceed ` +
        `it and the larger number describes a rate no session can reach. Lower handoffPerMinute, ` +
        `or raise handoffPerTenantPerMinute.`
    )
  }
}

/**
 * The image-input block, when present.
 *
 * Every bound is validated with a CEILING rather than merely clamped, so a host
 * that writes a number out of range learns at boot rather than discovering at
 * runtime that its number was quietly replaced by ours.
 *
 * An unknown key here aborts boot, which is the rule this package already applies
 * to capability parameters: an unknown key is a typo far more often than an
 * extension, and a typo in this block is the worst kind. `maxImageByte` instead
 * of `maxImageBytes` would silently restore the default bound; `mimImageLongEdgePx`
 * would silently switch the resolution floor off. Both look like working
 * configuration and neither has any symptom until a bill or a bad reading.
 */
function assertVisionConfig(vision: AIVisionConfig | undefined): void {
  if (vision === undefined) return
  if (typeof vision !== 'object' || vision === null) {
    fail('[ai] config.ai.vision, when set, must be an object')
  }
  assertKnownKeys('config.ai.vision', vision, AI_CONFIG_KEY_SPECS.vision, {
    consequence: 'turns a bound off without any symptom until a bill or a bad reading',
  })
  if (vision.preparer !== undefined) {
    if (typeof vision.preparer !== 'object' || vision.preparer === null) {
      fail('[ai] config.ai.vision.preparer, when set, must be an object with a prepare() method')
    }
    if (typeof vision.preparer.prepare !== 'function') {
      fail(
        '[ai] config.ai.vision.preparer.prepare must be a function ' +
          '({ bytes, mediaType, signal }) => Promise<PreparedImage>'
      )
    }
    // A declared version NEWER than this satellite understands aborts the boot,
    // the same answer the capability manifest gives: better not to start than to
    // start reading half of a seam. Declaring none is allowed and means the
    // pre-versioning shape, exactly as an unversioned provider registers.
    // K1 (D12-I1). ONE RULE, AND THE CONFORMANCE HARNESS CALLS THE SAME FUNCTION. This was one
    // of TEN hand-rolled comparisons of a declared contract version, six here and four in
    // `testing/conformance.ts`, and they did not agree: `assertContractVersion` refused a
    // version that is not a POSITIVE integer while the harness refused one that is not
    // NON-NEGATIVE, so `contractVersion: 0` passed every conformance suite this package
    // publishes and failed the deploy. `admitSeamContract` carries the boot rule, because a
    // deployment is held to the boot rule.
    const compat = admitSeamContract({
      seam: 'config.ai.vision.preparer',
      declared: vision.preparer.contractVersion,
      implemented: IMAGE_PREPARER_CONTRACT_VERSION,
    })
    if (!compat.ok) fail(`[ai] ${compat.detail}`)
  }
  assertBoundedInteger(
    'vision.prepareTimeoutMs',
    vision.prepareTimeoutMs,
    MAX_AI_IMAGE_PREPARE_TIMEOUT_MS
  )
  assertBoundedInteger('vision.maxImageBytes', vision.maxImageBytes, MAX_AI_MAX_IMAGE_BYTES)
  assertBoundedInteger(
    'vision.maxImagesPerRequest',
    vision.maxImagesPerRequest,
    MAX_AI_MAX_IMAGES_PER_REQUEST
  )
  assertBoundedInteger(
    'vision.maxImageBytesPerRequest',
    vision.maxImageBytesPerRequest,
    MAX_AI_MAX_IMAGE_BYTES_PER_REQUEST
  )
  // M1's two ceilings, through the existing `assertBound` and therefore the existing `fail()`
  // choke. Two constants and two list entries, not a new mechanism, which is what the invariant
  // says it is buying here.
  assertBoundedInteger('vision.maxImagePixels', vision.maxImagePixels, MAX_AI_MAX_IMAGE_PIXELS)
  assertBoundedInteger(
    'vision.maxImagePixelsPerRequest',
    vision.maxImagePixelsPerRequest,
    MAX_AI_MAX_IMAGE_PIXELS_PER_REQUEST
  )
  assertBoundedInteger(
    'vision.minImageLongEdgePx',
    vision.minImageLongEdgePx,
    MAX_AI_MIN_IMAGE_LONG_EDGE_PX
  )

  if (vision.signatures !== undefined) {
    if (!Array.isArray(vision.signatures)) {
      fail('[ai] config.ai.vision.signatures, when set, must be an array of { mediaType, match }')
    }
    vision.signatures.forEach((signature, index) => {
      const at = `[ai] config.ai.vision.signatures[${index}]`
      if (typeof signature !== 'object' || signature === null) fail(`${at} must be an object`)
      assertKnownKeys(
        `config.ai.vision.signatures[${index}]`,
        signature,
        AI_CONFIG_KEY_SPECS['vision.signatures[]']
      )
      if (typeof signature.mediaType !== 'string' || signature.mediaType.length === 0) {
        fail(`${at}.mediaType must be a non-empty string`)
      }
      if (!Array.isArray(signature.match) || signature.match.length === 0) {
        fail(
          `${at}.match must be a non-empty array of { offset, hex }; an empty clause list would ` +
            `match every file, which is the opposite of identifying one`
        )
      }
      signature.match.forEach((clause: AIImageSignatureClause, clauseIndex: number) => {
        const clauseAt = `${at}.match[${clauseIndex}]`
        if (typeof clause !== 'object' || clause === null) fail(`${clauseAt} must be an object`)
        assertKnownKeys(
          `config.ai.vision.signatures[${index}].match[${clauseIndex}]`,
          clause,
          AI_CONFIG_KEY_SPECS['vision.signatures[].match[]']
        )
        // Offset ZERO is the first byte and the commonest clause there is, so this is the
        // range helper. The ceiling is the largest image this package admits anywhere: an
        // offset past that can never be reached, which is `providerCircuit.volumeThreshold`'s
        // defect wearing another field's name.
        assertRange(
          `${clauseAt.replace('[ai] config.ai.', '')}.offset`,
          clause.offset,
          0,
          MAX_AI_MAX_IMAGE_BYTES,
          'a clause offset past the largest admitted image can never match'
        )
        // ONE DECIDER for the hex, shared with the matcher that has to agree with it. The two
        // decided separately and disagreed: `hex: '  '` passed the regex here, survived the
        // even-length test because zero is even, and was refused by the matcher, so a host's
        // signature booted clean and could never fire.
        if (!isWholeByteHexClause(clause.hex)) {
          fail(
            `${clauseAt}.hex must be a whole number of bytes as hex digits, whitespace ` +
              `allowed (for example '89 50 4e 47'). An empty or odd-length clause matches ` +
              `nothing, so the signature it belongs to can never identify a file.`
          )
        }
      })
    })
  }

  if (vision.models !== undefined) {
    if (!Array.isArray(vision.models)) {
      fail(
        '[ai] config.ai.vision.models, when set, must be an array of model ids that can see ' +
          '(exact ids, the same strings a request names)'
      )
    }
    vision.models.forEach((model, index) => {
      if (typeof model !== 'string' || model.trim().length === 0) {
        fail(`[ai] config.ai.vision.models[${index}] must be a non-empty model id`)
      }
    })
  }
}

/**
 * The multi-page document block, which this satellite REFUSES.
 *
 * X7(a), and the user's decision of 2026-11-23 taking `06-extraction.md` section 8's
 * recommendation. This function used to validate the block in full, key by key and bound by
 * bound, over a rail CONSUMED BY NOTHING: `extraction/document_paginate.ts` is imported by no
 * module in this package, which `check-ai-config-rail-reachable.mjs` reports by walking the
 * import graph from every published entry and every ace command. So a host could write a
 * paginator, declare page and character bounds, boot clean, and send a multi-page document that
 * was never paginated, past every bound in the block.
 *
 * VALIDATION IS NOT CONSUMPTION, and a block validated this carefully was the stronger
 * advertisement: the care is what persuades a reader it works. That is clause (a)'s whole
 * subject, "configured is not consumed".
 *
 * REFUSED RATHER THAN WIRED, which was the choice offered. Wiring the rail would add a
 * request-path feature nobody asked for in order to close a bookkeeping defect, and the rail has
 * never run against a real document in this repository. The refusal is loud and immediate, which
 * is what separates it from sol's `plans.storage` case: there a host got silence, here they get a
 * boot failure naming the block.
 *
 * THE PER-KEY VALIDATION IS DELETED RATHER THAN KEPT BELOW THE REFUSAL, and the compiler is what
 * settled that: `fail` returns `never`, so a refusal at the top makes every line under it
 * unreachable, and unreachable validation is the same R4 shape one layer down. Its arguments are
 * not lost; they live on `AIDocumentsConfig` in `define_config.ts`, which is where a host reads
 * about the options, and the bounds they referred to are still exported constants. The day the
 * rail is wired, this is the function that has to come back.
 */
function assertDocumentsConfig(documents: AIDocumentsConfig | undefined): void {
  if (documents === undefined) return
  fail(
    '[ai] config.ai.documents is declared and this satellite consumes it NOWHERE. The pagination ' +
      'rail (`extraction/document_paginate.ts`) is reached by no published entry point and no ' +
      'command, so a paginator set here would never be called and a multi-page document would be ' +
      'sent whole, past every bound in this block. Remove it. It is refused rather than ignored ' +
      'because a validated option that does nothing is worse than an absent one: the care taken ' +
      'over validating it is what persuades a reader that it works.'
  )
}

/** The roles a host may write in its extraction preamble. */
const EXTRACT_PROMPT_ROLES: readonly string[] = ['system', 'user']

/**
 * The structured-output block, when present.
 *
 * The unknown-key rule earns its keep here as much as anywhere: `maxRepairAttempt`
 * would silently restore the default and `parseOutputs` would silently leave the
 * host's own validator switched off while the shipped subset checker quietly took
 * over. Both look like working configuration, and the second one only shows up as
 * documents that validate when the host believes they should not.
 */
function assertExtractConfig(extract: AIExtractConfig | undefined): void {
  if (extract === undefined) return
  if (typeof extract !== 'object' || extract === null) {
    fail('[ai] config.ai.extract, when set, must be an object')
  }
  assertKnownKeys('config.ai.extract', extract, AI_CONFIG_KEY_SPECS.extract, {
    consequence: 'turns a validator off without any symptom until a wrong answer is believed',
  })

  assertExtractSchemas(extract.schemas, extract)
  assertExtractPrompt(extract.prompt)

  if (extract.inspectBody !== undefined && typeof extract.inspectBody !== 'boolean') {
    fail('[ai] config.ai.extract.inspectBody, when set, must be a boolean')
  }

  if (extract.parseOutput !== undefined) {
    if (typeof extract.parseOutput !== 'object' || extract.parseOutput === null) {
      fail('[ai] config.ai.extract.parseOutput, when set, must be an object with a parse() method')
    }
    if (typeof extract.parseOutput.parse !== 'function') {
      fail(
        '[ai] config.ai.extract.parseOutput.parse must be a function ' +
          '({ value, schemaName, signal }) => unknown'
      )
    }
    // A declared version NEWER than this satellite understands aborts the boot,
    // the same answer the image preparer and the capability manifest give: better
    // not to start than to start reading half of a seam.
    const compat = admitSeamContract({
      seam: 'config.ai.extract.parseOutput',
      declared: extract.parseOutput.contractVersion,
      implemented: OUTPUT_PARSER_CONTRACT_VERSION,
    })
    if (!compat.ok) fail(`[ai] ${compat.detail}`)
  }

  // A resolver is the one option here whose absence is meaningful rather than a
  // default: it is what turns `x-ref` marks from annotation into a check. Something
  // that is not callable is neither, so it aborts the boot instead of leaving a
  // deployment that believes it verifies references and never calls anything.
  if (extract.resolveReference !== undefined) {
    if (typeof extract.resolveReference !== 'function') {
      fail(
        '[ai] config.ai.extract.resolveReference, when set, must be a function ' +
          '(reference, { tenantId, schemaName, signal }) => boolean | Promise<boolean>'
      )
    }
    // The same compat check the parser, the preparer and the catalog get, on the
    // only place a bare-function seam has to carry it. Declaring none is the
    // pre-versioning shape and stays allowed; declaring one this satellite does not
    // implement aborts the boot rather than running half a seam.
    const compat = admitSeamContract({
      seam: 'config.ai.extract.resolveReference',
      declared: extract.resolveReference.contractVersion,
      implemented: REFERENCE_RESOLVER_CONTRACT_VERSION,
    })
    if (!compat.ok) fail(`[ai] ${compat.detail}`)
  }

  assertBoundedInteger(
    'extract.parseTimeoutMs',
    extract.parseTimeoutMs,
    MAX_AI_OUTPUT_PARSE_TIMEOUT_MS
  )
  assertBoundedInteger('extract.maxOutputChars', extract.maxOutputChars, MAX_AI_MAX_EXTRACT_CHARS)
  // The three reference bounds refuse at boot what the gate would otherwise clamp at
  // request time. Both exist on purpose and they are not redundant: an operator who
  // wrote 500 meant 500, and silently running 64 for the life of the deployment is
  // how a budget stops being the number anybody believes. The clamp stays as the
  // runtime backstop for a value that reaches the gate without passing through here.
  assertBoundedInteger('extract.maxReferences', extract.maxReferences, MAX_AI_REFERENCES_PER_ANSWER)
  assertBoundedInteger(
    'extract.referenceConcurrency',
    extract.referenceConcurrency,
    MAX_AI_REFERENCE_CONCURRENCY
  )
  assertBoundedInteger(
    'extract.referenceTimeoutMs',
    extract.referenceTimeoutMs,
    MAX_AI_REFERENCE_TIMEOUT_MS
  )

  // The keys of `schemas` ARE the names a request asks for and the names a rule
  // points at; the declaration check above already refused a key and a `name` that
  // disagree, so reading the keys here is reading the one vocabulary.
  assertFieldPredicates(extract.predicates, new Set(Object.keys(extract.schemas ?? {})))
  assertBoundedInteger(
    'extract.predicateTimeoutMs',
    extract.predicateTimeoutMs,
    MAX_AI_PREDICATE_TIMEOUT_MS
  )
  assertExtractReviewRules(extract.review, new Set(Object.keys(extract.schemas ?? {})))
  assertBoundedInteger('extract.reviewTimeoutMs', extract.reviewTimeoutMs, MAX_AI_REVIEW_TIMEOUT_MS)
  // THE RELATIONS, FROM THE TABLE RATHER THAN WRITTEN OUT HERE. Each is a pair of
  // numbers that are fine on their own and broken together, and the deployment is
  // broken from the moment it boots: the crossing is a fixed property of the
  // configuration, so the first request to reach the limit is paid for and then
  // refused. One of these was checked here in an inline `if` and the other two were
  // checked nowhere.
  //
  // `admittedChars` is the one derivation, so the number in the refusal and the
  // number `MAX_AI_MAX_EXTRACT_CHARS` advertises cannot drift apart.
  const holdRelation = envelopeById('review-hold')
  const cacheRelation = envelopeById('answer-cache')
  if (holdRelation === undefined || cacheRelation === undefined) {
    // Not a host's fault and not reachable without an edit to the table, which is
    // exactly why it refuses rather than skipping: a relation that stopped existing
    // is a check that stopped running, and the boot is the last place that can say so.
    fail('[ai] the derived bound relations are missing a row this check needs')
  }

  // Only when review rules exist, because only a held answer goes through the
  // idempotency store's byte cap. A host with no rules never holds anything and has
  // no business being told to shrink its output for a control it does not use.
  const holdableChars = admittedChars(holdRelation)
  if (
    Array.isArray(extract.review) &&
    extract.review.length > 0 &&
    typeof extract.maxOutputChars === 'number' &&
    extract.maxOutputChars > holdableChars
  ) {
    fail(
      `[ai] config.ai.extract.maxOutputChars is ${extract.maxOutputChars}, but with review ` +
        `rules configured an answer has to fit the idempotency store to be held for a ` +
        `person, which leaves ${holdableChars} characters at most. As written, an ` +
        `extraction at the limit is paid for and then refused with held_answer_too_large. ` +
        `Lower maxOutputChars, or remove the review rules.`
    )
  }

  // THE SECOND RELATION DOES NOT GET A REFUSAL OF ITS OWN, and that absence is the
  // mechanism rather than a gap. Every 200 answer is cached so an Idempotency-Key
  // can replay it, whether or not a person ever looks at it, and an entry over the
  // store's cap is dropped, so the retry a client was told was free pays for the
  // whole extraction again. That pair was checked nowhere. What closes it is that
  // `MAX_AI_MAX_EXTRACT_CHARS` is DERIVED from this relation, so
  // `assertBoundedInteger('extract.maxOutputChars', …)` above already refuses every value the
  // cache cannot hold, with its own message and the same number. A second check
  // beside it would be the redundant device this bundle punishes: unreachable by
  // construction, and therefore a control nobody could ever watch fail.
  //
  // WHAT IS NOT REDUNDANT is whether the two still agree. The constant writes the
  // arithmetic out inline, because importing the table there would be a cycle, so a
  // drift between the table and the published ceiling is exactly the two-authors
  // problem this invariant is about, one layer up. Boot is where that is cheap to
  // catch and free to state.
  const cacheableChars = admittedChars(cacheRelation)
  if (cacheableChars !== MAX_AI_MAX_EXTRACT_CHARS) {
    fail(
      `[ai] the answer-cache relation admits ${cacheableChars} characters and ` +
        `MAX_AI_MAX_EXTRACT_CHARS advertises ${MAX_AI_MAX_EXTRACT_CHARS}. They are the same ` +
        `number by construction or the published ceiling is one the cache cannot honour, which ` +
        `is the defect this relation exists for. Not a host's fault: the two are written in ` +
        `two files because importing the table into the constants would be a cycle.`
    )
  }
  // Zero is allowed and means "one attempt, no re-asks", which is a real posture:
  // a host that would rather see the failure than pay twice for it.
  assertRange(
    'extract.maxRepairAttempts',
    extract.maxRepairAttempts,
    0,
    MAX_AI_EXTRACT_REPAIR_ATTEMPTS
  )
}

/**
 * The declared extractions, when present.
 *
 * The whole check is `compileExtractSchema`, run at boot on every one of them. It is
 * strictly better than re-validating the shape here, because it is the SAME walk the
 * request path relies on: a schema that compiles at boot is a schema that compiles on
 * the request, and a schema that would have thrown mid-extraction throws at start-up
 * instead, where a deploy fails visibly rather than a tenant's first invoice does.
 *
 * The compiled results are thrown away. Compiling is cheap, memoized per config object
 * on the request path, and keeping them here would mean a second place that decides
 * what a schema is.
 */
function assertExtractSchemas(
  schemas: AIExtractConfig['schemas'],
  extract: Pick<AIExtractConfig, 'predicates' | 'review'>
): void {
  if (schemas === undefined) return
  if (typeof schemas !== 'object' || schemas === null || Array.isArray(schemas)) {
    fail('[ai] config.ai.extract.schemas, when set, must be an object keyed by schema name')
  }
  for (const [key, declaration] of Object.entries(schemas)) {
    if (typeof declaration !== 'object' || declaration === null) {
      fail(`[ai] config.ai.extract.schemas.${key} must be a { name, schema } declaration`)
    }
    // The key IS the name a request asks for, so a declaration whose `name` says
    // something else would be reachable under one word and reported under another,
    // in the audit row and in the re-ask the model reads.
    if (declaration.name !== key) {
      fail(
        `[ai] config.ai.extract.schemas.${key} declares name "${String(declaration.name)}". ` +
          `The key is what a request names and what the audit row records, so they have to agree.`
      )
    }
    let compiled
    try {
      compiled = compileExtractSchema(declaration)
    } catch (error) {
      fail(`[ai] config.ai.extract.schemas.${key}: ${(error as Error).message}`)
    }
    assertTraceFits(key, compiled, extract)
  }
}

/**
 * THE THIRD RELATION: can a trace for this schema ever fit its own cap.
 *
 * Here rather than beside the other two, because this one is per SCHEMA and they are
 * per deployment: it needs the compiled leaves, which exist for exactly as long as
 * the loop above runs. The figure is an exact upper bound and not an estimate, for
 * the reason `traceWorstCaseChars` argues: nothing model-authored enters a trace, so
 * every varying term is a host-authored name or a bounded primitive.
 *
 * It refuses a deployment whose EVERY answer would lose its explanation. A
 * deployment where some answers do is the runtime event's business, and the split is
 * what keeps the boot refusal honest: the reference count is the one term a schema
 * does not bound, since how many identifiers an answer carries is the model's.
 */
function assertTraceFits(
  key: string,
  compiled: ReturnType<typeof compileExtractSchema>,
  extract: Pick<AIExtractConfig, 'predicates' | 'review'>
): void {
  const relation = envelopeById('derivation-trace')
  if (relation === undefined) {
    fail('[ai] the derived bound relations are missing the derivation-trace row')
  }
  const reviewNames = Array.isArray(extract.review)
    ? extract.review.map((rule) => String((rule as { name?: unknown }).name ?? ''))
    : []
  const ruleNames = Array.isArray(extract.predicates)
    ? extract.predicates.map((rule) => String((rule as { name?: unknown }).name ?? ''))
    : []
  const worst = traceWorstCaseChars({
    fieldPaths: extractSchemaLeaves(compiled).map((leaf) => leaf.path),
    ruleNames,
    reviewRuleNames: reviewNames,
    // THE CEILING AND NOT THE CONFIGURED VALUE, which is both more conservative and
    // the reason this file does not import the reference gate. A boot bound has to
    // hold for whatever a host may set, and `MAX_AI_REFERENCES_PER_ANSWER` is the
    // most they can; reading the resolved setting would also pull `reference_gate.ts`
    // into this validator's value closure, and with it `runtime/host_deadline.ts`,
    // which `check-ai-validate-config-is-leaf.mjs` refuses by directory. It caught
    // that edge on the first run, which is the rule covering the heavy module created
    // tomorrow exactly as its own register row says.
    maxReferences: MAX_AI_REFERENCES_PER_ANSWER,
    longestReferenceKind: compiled.referenceFields.reduce(
      (longest, field) => Math.max(longest, field.kind.length),
      0
    ),
  })
  if (worst > relation.ceilingBytes) {
    fail(
      `[ai] config.ai.extract.schemas.${key} declares enough fields, rules and references that ` +
        `its derivation trace needs up to ${worst} characters, against a cap of ` +
        `${relation.ceilingBytes}. Every answer for this schema would have its trace DISCARDED, ` +
        `so the audit row that somebody asks about is the one with no account of itself. Split ` +
        `the schema, shorten the field paths, or lower referenceBudget.`
    )
  }
}

/**
 * The host's extraction preamble, when present.
 *
 * The first check is the one that carries I4 rather than the ones that look like
 * validation. `prompt` has to be DATA: a function here would be a per-request system
 * prompt, and a per-request system prompt is a supported route for one tenant's
 * document to become the next tenant's trusted instruction. The type already says
 * so, but a host writes its config in a file TypeScript is happy to have inferred
 * loosely, so boot says so too, by name, with the reason attached.
 *
 * The rest are bounds, and they are bounds on something re-sent on every extraction
 * and every re-ask, so an unbounded preamble is a standing charge rather than a
 * one-off mistake.
 */
function assertExtractPrompt(prompt: readonly AIExtractPromptTurn[] | undefined): void {
  if (prompt === undefined) return
  if (typeof prompt === 'function') {
    fail(
      '[ai] config.ai.extract.prompt must be a static array of turns, never a function. ' +
        "A prompt computed per request could carry one tenant's document into the next " +
        "tenant's instructions, which is the isolation invariant (I4) this option is shaped to keep."
    )
  }
  if (!Array.isArray(prompt)) {
    fail('[ai] config.ai.extract.prompt, when set, must be an array of { role, content } turns')
  }
  if (prompt.length === 0) {
    fail(
      '[ai] config.ai.extract.prompt, when set, must carry at least one turn. ' +
        'Omit the option entirely to lead with the schema alone.'
    )
  }
  if (prompt.length > MAX_AI_EXTRACT_PROMPT_TURNS) {
    fail(
      `[ai] config.ai.extract.prompt carries ${prompt.length} turns, over the ` +
        `${MAX_AI_EXTRACT_PROMPT_TURNS} bound. A preamble is a standing instruction; ` +
        `few-shot examples belong in the schema's own field descriptions.`
    )
  }
  let total = 0
  prompt.forEach((turn, index) => {
    if (typeof turn !== 'object' || turn === null) {
      fail(`[ai] config.ai.extract.prompt[${index}] must be a { role, content } object`)
    }
    assertKnownKeys(
      `config.ai.extract.prompt[${index}]`,
      turn,
      AI_CONFIG_KEY_SPECS['extract.prompt[]']
    )
    if (!EXTRACT_PROMPT_ROLES.includes(turn.role)) {
      fail(
        `[ai] config.ai.extract.prompt[${index}].role must be one of ` +
          `${EXTRACT_PROMPT_ROLES.join(', ')}. An assistant turn in a standing preamble is a ` +
          `conversation that never happened, and the model is free to read it as one.`
      )
    }
    if (typeof turn.content !== 'string' || turn.content.length === 0) {
      fail(`[ai] config.ai.extract.prompt[${index}].content must be a non-empty string`)
    }
    total += turn.content.length
  })
  if (total > MAX_AI_EXTRACT_PROMPT_CHARS) {
    fail(
      `[ai] config.ai.extract.prompt is ${total} characters, over the ` +
        `${MAX_AI_EXTRACT_PROMPT_CHARS} bound. The preamble is re-sent on every extraction ` +
        `and every re-ask, so its length is paid for on every one of them.`
    )
  }
}

/** One `config.ai.extract` bound: an integer inside its documented range, or a boot abort. */
/**
 * The cross-field rules, when present.
 *
 * Every check here is one a deployment would otherwise discover on a request, and
 * two of them are worth naming. A rule without `onFail` is refused rather than
 * defaulted, because both defaults are wrong to assume: `warn` ships a rule its
 * author believed was enforced, and `block` turns a rule somebody added to observe
 * into an outage. And a duplicate NAME is refused because the name is the whole
 * identity of a rule downstream: it is what the refusal says, what the guard counts
 * and what the audit note records, so two rules sharing one makes a report that
 * cannot be read.
 */
function assertFieldPredicates(
  predicates: readonly AIFieldPredicate[] | undefined,
  declaredSchemaNames: ReadonlySet<string>
): void {
  if (predicates === undefined) return
  if (!Array.isArray(predicates)) {
    fail('[ai] config.ai.extract.predicates, when set, must be an array of rules')
  }
  if (predicates.length > MAX_AI_FIELD_PREDICATES) {
    fail(
      `[ai] config.ai.extract.predicates declares ${predicates.length} rules, over the ` +
        `${MAX_AI_FIELD_PREDICATES} ceiling. Every rule runs on every extraction it applies ` +
        `to, so the list is a bound on per-request work rather than a matter of taste.`
    )
  }

  const seen = new Set<string>()
  predicates.forEach((predicate, index) => {
    const at = `config.ai.extract.predicates[${index}]`
    if (typeof predicate !== 'object' || predicate === null) {
      fail(`[ai] ${at} must be a { name, onFail, check } rule`)
    }
    assertKnownKeys(at, predicate, AI_CONFIG_KEY_SPECS['extract.predicates[]'])
    if (typeof predicate.name !== 'string' || predicate.name.trim().length === 0) {
      fail(
        `[ai] ${at}.name must be a non-empty string. It is what the refusal names, what the ` +
          `guard counts and what the audit note records, so it should read like something an ` +
          `operator can act on.`
      )
    }
    if (predicate.name.length > MAX_AI_FIELD_PREDICATE_NAME_CHARS) {
      fail(`[ai] ${at}.name is longer than ${MAX_AI_FIELD_PREDICATE_NAME_CHARS} characters`)
    }
    if (seen.has(predicate.name)) {
      fail(
        `[ai] ${at}.name "${predicate.name}" is declared twice. A rule's name is its identity ` +
          `in every report it appears in, so two rules cannot share one.`
      )
    }
    seen.add(predicate.name)

    if (predicate.onFail !== 'block' && predicate.onFail !== 'warn') {
      fail(
        `[ai] ${at}.onFail must be 'block' or 'warn'. There is no default, on purpose: 'warn' ` +
          `would ship a rule its author believed was enforced, and 'block' would turn a rule ` +
          `added to observe into an outage.`
      )
    }
    if (typeof predicate.check !== 'function') {
      fail(
        `[ai] ${at}.check must be a function (value, { tenantId, schemaName, signal }) => ` +
          `boolean | Promise<boolean>`
      )
    }
    if (predicate.schemas !== undefined) {
      if (!Array.isArray(predicate.schemas) || predicate.schemas.length === 0) {
        fail(
          `[ai] ${at}.schemas, when set, must be a non-empty array of schema names. Absent ` +
            `means every schema; an empty array would mean none, which is a rule that cannot ` +
            `run and is a typo every time.`
        )
      }
      for (const name of predicate.schemas) {
        if (typeof name !== 'string' || name.trim().length === 0) {
          fail(`[ai] ${at}.schemas must contain non-empty schema names`)
        }
        // A rule pointed at a schema this deployment does not declare never runs, and
        // it never says so. That is the failure mode this whole file exists to stop:
        // configuration that looks like it is working.
        if (!declaredSchemaNames.has(name)) {
          fail(
            `[ai] ${at}.schemas names "${name}", which is not declared in ` +
              `config.ai.extract.schemas. A rule pointed at a schema that does not exist never ` +
              `runs and never reports that it did not.`
          )
        }
      }
    }

    const compat = admitSeamContract({
      seam: at,
      declared: predicate.contractVersion,
      implemented: FIELD_PREDICATE_CONTRACT_VERSION,
    })
    if (!compat.ok) fail(`[ai] ${compat.detail}`)
  })
}

/**
 * The rules that decide an answer needs a person, when present.
 *
 * The check that earns its keep here is `summarize`. It is the only thing standing
 * between a person and their agreement, so a rule missing one would mean somebody
 * being asked to approve a blank, and there is no honest default to fall back on: the
 * satellite cannot describe a document it is forbidden to understand. Boot refuses it
 * rather than the ninth invoice of the morning discovering it.
 */
function assertExtractReviewRules(
  rules: readonly AIExtractReviewRule[] | undefined,
  declaredSchemaNames: ReadonlySet<string>
): void {
  if (rules === undefined) return
  if (!Array.isArray(rules)) {
    fail('[ai] config.ai.extract.review, when set, must be an array of rules')
  }
  if (rules.length > MAX_AI_EXTRACT_REVIEW_RULES) {
    fail(
      `[ai] config.ai.extract.review declares ${rules.length} rules, over the ` +
        `${MAX_AI_EXTRACT_REVIEW_RULES} ceiling. Every rule runs on every extraction it ` +
        `applies to, so the list is a bound on per-request work rather than a matter of taste.`
    )
  }

  const seen = new Set<string>()
  rules.forEach((rule, index) => {
    const at = `config.ai.extract.review[${index}]`
    if (typeof rule !== 'object' || rule === null) {
      fail(`[ai] ${at} must be a { name, when, summarize } rule`)
    }
    assertKnownKeys(at, rule, AI_CONFIG_KEY_SPECS['extract.review[]'])
    if (typeof rule.name !== 'string' || rule.name.trim().length === 0) {
      fail(
        `[ai] ${at}.name must be a non-empty string. It is what the challenge names, what ` +
          `the guard counts and what the audit row records, so it should read like something ` +
          `an operator can act on.`
      )
    }
    if (rule.name.length > MAX_AI_EXTRACT_REVIEW_RULE_NAME_CHARS) {
      fail(`[ai] ${at}.name is longer than ${MAX_AI_EXTRACT_REVIEW_RULE_NAME_CHARS} characters`)
    }
    if (seen.has(rule.name)) {
      fail(
        `[ai] ${at}.name "${rule.name}" is declared twice. A rule's name is its identity in ` +
          `every report it appears in, so two rules cannot share one.`
      )
    }
    seen.add(rule.name)

    if (typeof rule.when !== 'function') {
      fail(
        `[ai] ${at}.when must be a function (value, { tenantId, schemaName, signal }) => ` +
          `boolean | Promise<boolean>, returning true when this answer needs a person`
      )
    }
    // No default is possible and none would be honest. A summary the satellite wrote
    // would be a sentence about a document it is forbidden to understand, and an empty
    // one is a person clicking approve on nothing at all.
    if (typeof rule.summarize !== 'function') {
      fail(
        `[ai] ${at}.summarize must be a function (value, context) => string. It is the only ` +
          `thing a person reads before agreeing, so it is required: this package cannot write ` +
          `it for you, and an approval given against a blank is not an approval.`
      )
    }
    if (rule.schemas !== undefined) {
      if (!Array.isArray(rule.schemas) || rule.schemas.length === 0) {
        fail(
          `[ai] ${at}.schemas, when set, must be a non-empty array of schema names. Absent ` +
            `means every schema; an empty array would mean none, which is a rule that cannot ` +
            `run and is a typo every time.`
        )
      }
      for (const name of rule.schemas) {
        if (typeof name !== 'string' || name.trim().length === 0) {
          fail(`[ai] ${at}.schemas must contain non-empty schema names`)
        }
        // A review rule pointed at a schema nobody declared never holds anything, and
        // never says so. That is the whole failure mode this file exists to stop, and it
        // is worse here than next door: what silently stops happening is human review.
        if (!declaredSchemaNames.has(name)) {
          fail(
            `[ai] ${at}.schemas names "${name}", which is not declared in ` +
              `config.ai.extract.schemas. A review rule pointed at a schema that does not ` +
              `exist never runs, so nothing is ever held and nobody is ever asked.`
          )
        }
      }
    }

    const compat = admitSeamContract({
      seam: at,
      declared: rule.contractVersion,
      implemented: EXTRACT_REVIEW_CONTRACT_VERSION,
    })
    if (!compat.ok) fail(`[ai] ${compat.detail}`)
  })
}

/**
 * Which models can see is declared once, in one place.
 *
 * `config.ai.vision.models` was the pre-catalog form of this question: a flat list
 * of ids the host declared could read a picture, because the catalog did not exist
 * yet. Now it does, and it answers the same question along with everything else it
 * knows about a model, so a deployment that declares both has two doors onto one
 * decision. Two doors onto one decision drift, and this one drifts into the
 * expensive direction: a model added to the vision list and not to the catalog is
 * a picture that never gets sent, and one added to the catalog and not to the
 * list is a picture refused 403 by a rail nobody remembered was still on.
 *
 * Refusing at boot rather than picking a winner is the same call the rest of this
 * file makes for an unknown key. Silently preferring the catalog would leave a
 * vision list in a config file doing nothing, which is exactly the shape of a
 * control an operator believes they still have.
 *
 * This landed with the router rather than with the catalog on purpose. Between
 * those two waves the catalog was declared and not yet consulted, so refusing the
 * pair then would have switched vision off in a deployment that had done
 * everything right.
 *
 * ITS PARAMETER IS THE TWO FIELDS IT READS, which B3 narrowed from `AiConfig`. The presence rule
 * keys on a validator's declared type, so a cross-field check annotated with the whole config read
 * as a validator of the root block owing a key walk the root's own validator already does. A
 * function that reads two fields saying it reads two fields is the honest form and it makes the
 * rule total rather than exempt.
 */
function assertOneVisionDeclaration(config: Pick<AiConfig, 'models' | 'vision'>): void {
  const listed = config.vision?.models
  if (config.models === undefined || listed === undefined) return
  fail(
    '[ai] config.ai.vision.models and config.ai.models cannot both be set: both declare which ' +
      'models can read a picture, and the two would drift. Move each id into its catalog entry ' +
      'as a `vision` capability and drop config.ai.vision.models; the rest of the vision block ' +
      '(the preparer and the bounds) stays exactly as it is.'
  )
}

/** Ceiling on declared tasks. A vocabulary, not a catalogue of every prompt somebody wrote. */
const MAX_DECLARED_TASKS = 64

/** Ceiling on what one task may demand. Past this the task is a model id with extra steps. */
const MAX_TASK_REQUIREMENTS = 16

/**
 * The model-catalog block, when present.
 *
 * Only the SHAPE is checked here, which is this package's rule for every seam a
 * host hands over: what the resolver returns is judged at request time, where a
 * malformed answer is a refusal rather than a deploy that will not start. The one
 * thing that is checked eagerly is the declared contract version, because a
 * resolver built against a newer seam than this satellite implements is not
 * something a request should discover.
 *
 * An unknown key aborts boot, the rule this package already applies to the vision
 * and extract blocks and to capability parameters. It matters more here than
 * anywhere: `resolveTimeoutMs` instead of `resolverTimeoutMs` would silently
 * restore the default deadline, and `catalogue` instead of `catalog` would leave
 * a deployment that believes it is routing by capability doing nothing of the
 * kind, with no symptom until somebody reads a bill.
 */
function assertModelsConfig(models: AIModelsConfig | undefined): void {
  if (models === undefined) return
  if (typeof models !== 'object' || models === null) {
    fail('[ai] config.ai.models, when set, must be an object')
  }
  assertKnownKeys('config.ai.models', models, AI_CONFIG_KEY_SPECS.models, {
    consequence:
      'leaves a deployment that believes it routes by capability doing nothing of the kind',
  })

  if (typeof models.catalog !== 'object' || models.catalog === null) {
    fail(
      '[ai] config.ai.models.catalog is required and must be an object with a resolve() method; ' +
        'the library ships no model table, so the host owns every model it can dial'
    )
  }
  if (typeof models.catalog.resolve !== 'function') {
    fail(
      '[ai] config.ai.models.catalog.resolve must be a function ' +
        '({ tenant, signal }) => Promise<ModelCatalog>'
    )
  }
  // A declared version NEWER than this satellite understands aborts the boot, the
  // same answer the capability manifest and the image preparer give: better not to
  // start than to start reading half of a seam. Declaring none is allowed and means
  // the pre-versioning shape, exactly as an unversioned provider registers.
  const compat = admitSeamContract({
    seam: 'config.ai.models.catalog',
    declared: models.catalog.contractVersion,
    implemented: MODEL_CATALOG_CONTRACT_VERSION,
  })
  if (!compat.ok) fail(`[ai] ${compat.detail}`)

  assertBoundedInteger(
    'models.resolverTimeoutMs',
    models.resolverTimeoutMs,
    MAX_AI_MODEL_CATALOG_TIMEOUT_MS
  )
  assertTaskDeclarations(models.tasks)
  assertRouteConfig(models.route)
}

/**
 * The comparator, when declared.
 *
 * Checked eagerly and against a CLOSED list, unlike the capability vocabulary two
 * functions down, and the asymmetry is the same one the catalog and the tasks
 * already have. A capability is the host's own word and this package only ever
 * compares it to another of the host's own words, so it has no standing to spell
 * it. A criterion is a branch in OUR comparator: a name we do not implement is
 * one nothing can evaluate, and a router that silently ignored it would rank by
 * an order nobody declared while the config file says otherwise.
 */
function assertRouteConfig(route: AIModelRouteConfig | undefined): void {
  if (route === undefined) return
  if (typeof route !== 'object' || route === null || Array.isArray(route)) {
    fail('[ai] config.ai.models.route, when set, must be an object')
  }
  assertKnownKeys('config.ai.models.route', route, AI_CONFIG_KEY_SPECS['models.route'])

  const order = route.order
  if (order === undefined) return
  if (!Array.isArray(order)) {
    fail(
      '[ai] config.ai.models.route.order, when set, must be an array of criteria in the ' +
        `order they apply (available: ${AI_ROUTE_CRITERIA.join(', ')})`
    )
  }
  // The bound comes first so a hostile config cannot hand this a million entries to
  // walk, and it does NOT claim to know which mistake was made. The old message said
  // "so at least one is repeated", which is only true when every entry is a real
  // criterion; a fifth entry that is simply not one of the four made the refusal name
  // a cause that was not there and send the reader looking for a duplicate.
  if (order.length > AI_ROUTE_CRITERIA.length) {
    fail(
      `[ai] config.ai.models.route.order lists ${order.length} entries and there are only ` +
        `${AI_ROUTE_CRITERIA.length} criteria (${AI_ROUTE_CRITERIA.join(', ')}), so at least ` +
        `one is repeated or is not a criterion`
    )
  }
  const seen = new Set<string>()
  for (const criterion of order) {
    if (typeof criterion !== 'string' || !AI_ROUTE_CRITERIA.includes(criterion as never)) {
      fail(
        `[ai] config.ai.models.route.order contains ${JSON.stringify(criterion)}, which is ` +
          `none of ${AI_ROUTE_CRITERIA.join(', ')}`
      )
    }
    // A repeat is not harmless-but-untidy, it is a statement that reads as a
    // tie-break and cannot be one: the second application runs only on entries the
    // first already declared equal, so it decides nothing. Whoever wrote it meant
    // a different criterion.
    if (seen.has(criterion)) {
      fail(
        `[ai] config.ai.models.route.order lists "${criterion}" twice; the second application ` +
          `only ever sees entries the first called equal, so it can break no tie`
      )
    }
    seen.add(criterion)
  }
}

/**
 * The task vocabulary, when declared.
 *
 * Unlike the catalog, this one IS checked eagerly, and the asymmetry is the
 * point: the catalog is answered by a resolver at request time, where a
 * malformed answer is a refusal a tenant pays for, while these are literals in a
 * file somebody edits and boot is the cheapest place to reject them.
 *
 * What the check reaches is worth stating, because it is less than it looks.
 * Shape and bounds, yes: `require` written for `requires` is otherwise a task
 * that mysteriously demands nothing, which is the failure that looks like
 * working software. The spelling of a capability, no, and not by omission: the
 * vocabulary is the host's own and open by decision, so `visoin` is
 * indistinguishable here from a name this deployment invented. What answers that
 * is the router, against a resolved catalog, where a requirement nothing
 * satisfies is a refusal that names it.
 */
function assertTaskDeclarations(
  tasks: Readonly<Record<string, AITaskDeclaration>> | undefined
): void {
  if (tasks === undefined) return
  if (typeof tasks !== 'object' || tasks === null || Array.isArray(tasks)) {
    fail('[ai] config.ai.models.tasks, when set, must be an object keyed by task name')
  }

  const names = Object.keys(tasks)
  if (names.length > MAX_DECLARED_TASKS) {
    fail(
      `[ai] config.ai.models.tasks declares ${names.length} tasks, past the ` +
        `${MAX_DECLARED_TASKS} ceiling; a task vocabulary this large is a prompt library, and ` +
        `the router matches every request against it`
    )
  }

  for (const name of names) {
    const at = `config.ai.models.tasks.${name}`
    if (name.length === 0 || name.length > MAX_AI_TASK_NAME_CHARS) {
      fail(
        `[ai] a task name must be between 1 and ${MAX_AI_TASK_NAME_CHARS} characters; ` +
          `"${name.slice(0, MAX_AI_TASK_NAME_CHARS)}" is not`
      )
    }
    const declaration = tasks[name]
    // An array reaches the key walk below and reports its indices as unknown
    // options, which names the wrong mistake: the host wrote the requirements
    // where the declaration goes, and being told `tasks.ocr.0` is not an option
    // sends them looking for a key called `0`.
    if (typeof declaration !== 'object' || declaration === null || Array.isArray(declaration)) {
      fail(`[ai] ${at} must be an object, even when it requires nothing`)
    }
    assertKnownKeys(at, declaration, AI_CONFIG_KEY_SPECS['models.tasks.*'])
    const requires = declaration.requires
    if (requires === undefined) continue
    if (!Array.isArray(requires)) {
      fail(`[ai] ${at}.requires, when set, must be an array of capability names`)
    }
    if (requires.length > MAX_TASK_REQUIREMENTS) {
      fail(
        `[ai] ${at}.requires declares ${requires.length} capabilities, past the ` +
          `${MAX_TASK_REQUIREMENTS} ceiling; a task this specific is a model id with extra steps`
      )
    }
    for (const capability of requires) {
      if (typeof capability !== 'string' || capability.length === 0) {
        fail(`[ai] ${at}.requires must contain only non-empty capability names`)
      }
    }
    // A duplicate is harmless to match and a sign the list was edited twice, so it
    // is named rather than deduplicated: silently fixing a host's config is how a
    // reader ends up believing the file says something it does not.
    if (new Set(requires).size !== requires.length) {
      fail(`[ai] ${at}.requires names the same capability twice`)
    }
  }
}

/**
 * The shared answer cache, when present.
 *
 * `enabled` is REQUIRED and has no default, which breaks this file's usual habit of
 * treating a present block as intent. The break is deliberate and it is the whole
 * posture of the feature: every other optional block only tunes something, so writing
 * it can safely mean wanting it. This one decides whether one tenant's users may
 * receive each other's answers. A host that wrote the block to set a TTL, or lifted it
 * from an example, has expressed no opinion at all about answer sharing, and reading
 * one into their config is exactly the kind of quiet default that ends with a customer
 * holding somebody else's reply. Neither direction is a safe guess, so we refuse to
 * guess, which is the same reasoning `applicableProfiles[].onFail` is validated under.
 *
 * `ttlMs` is a staleness window rather than a performance knob, and it is bounded
 * twice: by {@link MAX_AI_SEMANTIC_CACHE_TTL_MS} here, and by `AI_MAX_RESIDUAL_TTL_MS`
 * at the moment of the write, which is the retention bound the docs publish to a DPO.
 * The second is not redundant. This one bounds what an operator may ASK for; that one
 * bounds what any writer in the package may actually store, and it is the number a
 * data-protection answer is written against.
 */
function assertSemanticCacheConfig(
  cache: AiSemanticCacheConfig | undefined,
  embedding: AIEmbeddingConfig | undefined
): void {
  if (cache === undefined) return
  if (typeof cache !== 'object' || cache === null) {
    fail('[ai] config.ai.semanticCache, when set, must be an object')
  }
  assertKnownKeys('config.ai.semanticCache', cache, AI_CONFIG_KEY_SPECS.semanticCache, {
    consequence: 'leaves answer sharing in whatever state the host did not choose',
  })
  if (typeof cache.enabled !== 'boolean') {
    fail(
      '[ai] config.ai.semanticCache.enabled must be true or false. There is no default, ' +
        "on purpose: this block decides whether one tenant's users may be served each " +
        "other's answers, and writing the block is not the same as asking for that. " +
        'Say `enabled: false` to configure it without turning it on.'
    )
  }
  // R4 (D13-I4). Shape only, like every other acknowledgement in this block: what it MEANS is
  // read by `decideSemanticCacheSharing`, which is the one place the sharing ladder asks about the
  // response pipeline at all.
  if (
    cache.acknowledgeCallerInvariantRedaction !== undefined &&
    typeof cache.acknowledgeCallerInvariantRedaction !== 'boolean'
  ) {
    fail(
      '[ai] config.ai.semanticCache.acknowledgeCallerInvariantRedaction, when set, must be a ' +
        'boolean'
    )
  }
  if (cache.ttlMs !== undefined) {
    assertBoundedInteger('semanticCache.ttlMs', cache.ttlMs, MAX_AI_SEMANTIC_CACHE_TTL_MS)
  }
  if (cache.maxDistance !== undefined) {
    // Strictly inside 0 and 1, and the top of that range is the load-bearing half. A
    // cosine distance of 1 is orthogonality, which for text embeddings means the two
    // questions have nothing to do with each other; admitting it, or anything above it
    // on the way to 2, would make whichever question landed in the index first the
    // answer to every question that followed. The bottom is refused because a ceiling
    // of 0 asks for an identical vector, which is the exact tier's job and already free.
    // B1: this re-implemented `assertFraction` byte for byte, which is why the review read the
    // field as ceiling-less when it is the most tightly bounded number in the block. What the
    // helper cannot say is what a cosine distance MEANS here, so that is the note.
    assertFraction(
      'semanticCache.maxDistance',
      cache.maxDistance,
      'It is the same number /ai/retrieve reports for a match: 0 is the same direction and 1 ' +
        'is unrelated, so a ceiling of 1 or more would answer every question with whichever ' +
        'one was asked first'
    )
  }
  if (cache.maxIndexEntries !== undefined) {
    assertBoundedInteger(
      'semanticCache.maxIndexEntries',
      cache.maxIndexEntries,
      MAX_AI_SEMANTIC_INDEX_ENTRIES
    )
  }
  assertSemanticIndexFits(cache, embedding)
}

/**
 * The similarity index has to fit the store that holds it, and boot is where that is
 * decided rather than the request path.
 *
 * The ring is one value under one key, written through the same
 * {@link AI_IDEMPOTENCY_MAX_BYTES} cap as any cached response, and an oversized write
 * is SKIPPED there rather than reported: that is right for one answer that was too big
 * to cache, and wrong here, because the ring only crosses the cap once it is full, so
 * the cache would learn normally for a few minutes and then stop learning forever with
 * nothing to see. The arithmetic is knowable at boot from two numbers the host already
 * chose, so it is checked at boot and the message carries the sum.
 *
 * Deliberately checked even when {@link AiSemanticCacheConfig.maxDistance} is absent
 * and the index is never written. A host raising the ring first and turning similarity
 * on afterwards would otherwise get the refusal on the second change, attributed to the
 * wrong one.
 */
function assertSemanticIndexFits(
  cache: Pick<AiSemanticCacheConfig, 'maxIndexEntries'>,
  embedding: Pick<AIEmbeddingConfig, 'dimension'> | undefined
): void {
  const entries = cache.maxIndexEntries ?? DEFAULT_AI_SEMANTIC_INDEX_ENTRIES
  const dimension = embedding?.dimension ?? DEFAULT_EMBEDDING_DIM
  // Vector bytes are `dimension * 4`, base64 costs 4 bytes per 3, and each row also
  // carries a hex MAC, a model name and the JSON punctuation around them. The margin is
  // generous on purpose: this refuses a configuration that would work until it did not.
  const perEntry = Math.ceil((dimension * 4 * 4) / 3) + AI_SEMANTIC_INDEX_ROW_OVERHEAD_BYTES
  const total = entries * perEntry
  if (total > AI_IDEMPOTENCY_MAX_BYTES) {
    fail(
      `[ai] config.ai.semanticCache.maxIndexEntries is ${entries}, which at an embedding ` +
        `dimension of ${dimension} makes a similarity index of about ${total} bytes, over ` +
        `the ${AI_IDEMPOTENCY_MAX_BYTES}-byte cap the idempotency store writes through. ` +
        `The index would be written until it filled up and then silently stop, so the ` +
        `cache would quietly stop learning. Lower maxIndexEntries to at most ` +
        `${Math.floor(AI_IDEMPOTENCY_MAX_BYTES / perEntry)}, or lower the dimension`
    )
  }
}

/**
 * The currency cost governor, when present. `priceBook` and `currency` are required:
 * a governor with no prices enforces nothing, and a budget in an unnamed unit is a number
 * nobody can act on.
 *
 * `charsPerTokenEstimate` is the one field validated with a CEILING rather than clamped,
 * and the asymmetry is the point. A larger divisor estimates fewer input tokens, so the
 * reservation comes in under what the call really costs; `QuotaService.settle` clamps a
 * settle to its reservation, so the excess is not merely mis-estimated, it stops being
 * recorded at all and the budget reads healthy while it is being blown. Silently clamping
 * a host's 8 back to 4 would leave them believing a knob works; refusing at boot says so.
 * Lowering it only over-reserves, which settle corrects, so the floor stays open.
 */
function assertCostConfig(cost: AICostConfig | undefined): void {
  if (cost === undefined) return
  if (typeof cost !== 'object' || cost === null) {
    fail('[ai] config.ai.cost, when set, must be an object')
  }
  assertKnownKeys('config.ai.cost', cost, AI_CONFIG_KEY_SPECS.cost)
  if (typeof cost.priceBook !== 'function') {
    fail(
      '[ai] config.ai.cost.priceBook must be a function (tenant, { provider, model }) => ModelPrice | null; ' +
        'the library ships no price table, so the host owns every price'
    )
  }
  if (
    typeof cost.currency !== 'string' ||
    cost.currency.trim().length === 0 ||
    cost.currency.length > MAX_AI_COST_CURRENCY_CHARS
  ) {
    fail(
      `[ai] config.ai.cost.currency must be a non-empty string of at most ` +
        `${MAX_AI_COST_CURRENCY_CHARS} characters (an opaque accounting label such as 'USD'; ` +
        `the library never converts it)`
    )
  }
  assertBoundedInteger('cost.maxRequestMicros', cost.maxRequestMicros, MAX_AI_COST_REQUEST_MICROS)
  assertBoundedInteger(
    'cost.priceBookTimeoutMs',
    cost.priceBookTimeoutMs,
    MAX_AI_PRICE_BOOK_TIMEOUT_MS
  )
  assertFraction('cost.softThresholdRatio', cost.softThresholdRatio)
  // B1: bounded already, with the ceiling written into the branch instead of passed to a
  // helper, which is the other half of the same free choice. The reason this divisor may only be
  // lowered is the sharpest sentence in the block, so it travels as the note.
  assertBoundedInteger(
    'cost.charsPerTokenEstimate',
    cost.charsPerTokenEstimate,
    MAX_AI_CHARS_PER_TOKEN,
    'a larger divisor systematically UNDER-reserves, and because settle clamps to the ' +
      'reservation the excess spend would stop being recorded instead of being refused. Lower ' +
      'it to be more conservative, never raise it'
  )
  if (cost.acknowledgeUnbudgeted !== undefined && typeof cost.acknowledgeUnbudgeted !== 'boolean') {
    fail('[ai] config.ai.cost.acknowledgeUnbudgeted, when set, must be a boolean')
  }
}

/**
 * The tool / function-calling block, when present: the hooks are
 * functions, each static `registry` entry is a well-formed tool definition, and
 * every bound is a positive integer no larger than its hard ceiling. The loop and
 * executor also clamp these defensively at runtime, but validating here makes an
 * out-of-bounds or mistyped value a loud boot abort rather than a silent clamp on
 * the first stream. `registry` and `resolveTools` may coexist. The fail-closed
 * default-deny authorization posture (an absent `authorizeTool`) is a runtime
 * concern the `ai_tools` doctor check surfaces, not a config error.
 */
function assertToolsConfig(tools: AIToolsConfig | undefined): void {
  if (tools === undefined) return
  if (typeof tools !== 'object' || tools === null) {
    fail('[ai] config.ai.tools, when set, must be an object')
  }
  assertKnownKeys('config.ai.tools', tools, AI_CONFIG_KEY_SPECS.tools)
  if (typeof tools.actionTools === 'object' && tools.actionTools !== null) {
    assertKnownKeys(
      'config.ai.tools.actionTools',
      tools.actionTools,
      AI_CONFIG_KEY_SPECS['tools.actionTools'],
      { consequence: 'leaves every action tool refused while the config says they are enabled' }
    )
  }

  if (tools.resolveTools !== undefined && typeof tools.resolveTools !== 'function') {
    fail('[ai] config.ai.tools.resolveTools, when set, must be a function (ctx, tenant)')
  }
  if (tools.authorizeTool !== undefined && typeof tools.authorizeTool !== 'function') {
    fail('[ai] config.ai.tools.authorizeTool, when set, must be a function (ctx, tenant, toolName)')
  }
  if (
    tools.acknowledgeUnauthorizedTools !== undefined &&
    typeof tools.acknowledgeUnauthorizedTools !== 'boolean'
  ) {
    fail('[ai] config.ai.tools.acknowledgeUnauthorizedTools, when set, must be a boolean')
  }
  if (tools.surfaceToolArgs !== undefined && typeof tools.surfaceToolArgs !== 'boolean') {
    fail('[ai] config.ai.tools.surfaceToolArgs, when set, must be a boolean')
  }
  if (tools.actionTools !== undefined) {
    if (typeof tools.actionTools !== 'object' || tools.actionTools === null) {
      fail('[ai] config.ai.tools.actionTools, when set, must be an object { enabled? }')
    }
    if (tools.actionTools.enabled !== undefined && typeof tools.actionTools.enabled !== 'boolean') {
      fail('[ai] config.ai.tools.actionTools.enabled, when set, must be a boolean')
    }
  }
  if (tools.registry !== undefined) {
    if (!Array.isArray(tools.registry)) {
      fail('[ai] config.ai.tools.registry, when set, must be an array of tool definitions')
    }
    // The list a request path walks, bounded at the number the request path itself slices to.
    // `MAX_TOOL_DEFS` is REUSED rather than given a sibling, for `volumeThreshold`'s reason read
    // forwards: the boot bound and the per-request cap are the same quantity, and two numbers for
    // one quantity is how they stop agreeing. What this does NOT close is the silent drop when
    // static and dynamic tools together cross the cap, which is a request-time fact and D4-I3's.
    assertBoundedList('tools.registry', tools.registry, MAX_TOOL_DEFS)
    tools.registry.forEach(assertToolDefinition)
  }

  assertBoundedInteger('tools.maxRounds', tools.maxRounds, MAX_AI_TOOL_ROUNDS)
  assertBoundedInteger('tools.maxToolsPerRound', tools.maxToolsPerRound, MAX_TOOLS_PER_ROUND)
  assertBoundedInteger(
    'tools.maxToolCallsPerRequest',
    tools.maxToolCallsPerRequest,
    MAX_TOOL_CALLS_PER_REQUEST
  )
  assertToolCallBoundary(tools.maxToolCallsPerRequest, tools.maxRounds, tools.maxToolsPerRound)
  assertBoundedInteger('tools.toolTimeoutMs', tools.toolTimeoutMs, MAX_TOOL_TIMEOUT_MS)
  assertBoundedInteger('tools.maxToolResultChars', tools.maxToolResultChars, MAX_TOOL_RESULT_CHARS)
  assertBoundedInteger('tools.maxToolArgsChars', tools.maxToolArgsChars, MAX_TOOL_ARGS_CHARS)
  assertBoundedInteger(
    'tools.maxConcurrentPerTenant',
    tools.maxConcurrentPerTenant,
    MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT
  )
}

/**
 * A static `registry` tool definition, judged by the one checker the request path also
 * reads ({@link checkToolDefinition}), so the two cannot drift apart again. This arm
 * turns its verdict into a `fail()`; `resolveToolRegistry` turns the same verdict into a
 * drop plus `guard.ai_tool_denied`, because a dynamic tool arriving mid-request cannot
 * abort a boot that already happened.
 *
 * Two fields are newly refused here and both were refused by neither checker before:
 * a non-function `summarizeArgs`, which nothing looked at, and, through the shared
 * checker, every field the gate's copy had omitted.
 */
/**
 * The tool-call triple has to be coherent, which is C2 (D2-I2)'s boot half.
 *
 * `maxToolCallsPerRequest` was asserted entirely independently of
 * `maxRounds x maxToolsPerRound`, so boot accepted a triple whose call boundary falls
 * mid-round. The runtime half of this invariant now refuses to run a round it cannot
 * run WHOLE, so the configuration no longer half-applies anything; what it still does
 * is pay for a provider dial whose every call is then refused, on the one request that
 * reaches the boundary. Refusing it here is cheaper, and the pair cannot both be true
 * at once, which is the test this bundle applies to whether something should be
 * configurable at all.
 *
 * ## THE DOCUMENT'S CLAUSE IS "A MULTIPLE OF `maxRounds x maxToolsPerRound`" AND IT IS
 * ## WRONG IN BOTH DIRECTIONS, MEASURED
 *
 * Too strict: with the shipped defaults of four rounds and four tools per round the
 * product is 16, so a host declaring `maxToolCallsPerRequest: 4` would be refused
 * although four is exactly one full round's worth, which is a perfectly coherent thing
 * for a host to say. Rounds are consumed one at a time, so what must divide the total is
 * the PER-ROUND cap, not the product.
 *
 * Too loose, in the direction the clause does not look at all: a total ABOVE the product
 * is unreachable. A host writing 16 against three rounds of four can never get past 12,
 * and a number validated, clamped, stored and reachable by nothing is this corpus's
 * single commonest defect shape.
 *
 * ## IT ONLY JUDGES WHAT THE HOST DECLARED, which is the other correction
 *
 * `maxToolCallsPerRequest` defaults to the package hard cap, so judging the resolved
 * value would refuse the boot of every host that set `maxRounds: 3` and never thought
 * about the total: 16 is not a multiple of anything three times four produces. A
 * relation is between two things somebody SAID, and `embedding-token-hold` in
 * `bound_relations.ts` already takes exactly this shape, letting `declared` fall back to
 * `implied` when nothing was written.
 *
 * ## IT TAKES THREE NUMBERS AND NOT THE BLOCK, AND ANOTHER RAIL'S GUARD IS WHY
 *
 * The first version took `tools: AIToolsConfig`, and D10-I3's architectural spec went
 * red on it: any function in this file typed by a config block must walk that block's
 * generated key list, because a block with no walk accepts a typo silently and leaves
 * the option it was meant to set at its default with nothing to say so. The guard is
 * right in form and the shape it pushes to is the better one. This is not a block
 * VALIDATOR, it is a relation between three resolved numbers, and `assertToolsConfig`
 * has already walked the keys before it calls this. Naming the numbers says so.
 */
function assertToolCallBoundary(
  declared: number | undefined,
  maxRounds: number | undefined,
  maxToolsPerRound: number | undefined
): void {
  if (declared === undefined) return
  const perRound = resolveMaxToolsPerRound(maxToolsPerRound)
  const rounds = resolveMaxRounds(maxRounds)
  const reachable = rounds * perRound
  if (declared > reachable) {
    fail(
      `[ai] config.ai.tools.maxToolCallsPerRequest is ${declared} and ` +
        `maxRounds (${rounds}) over maxToolsPerRound (${perRound}) can only reach ` +
        `${reachable}: the difference is a ceiling no request can ever touch, which reads as a ` +
        'budget and is not one'
    )
  }
  if (declared % perRound !== 0) {
    fail(
      `[ai] config.ai.tools.maxToolCallsPerRequest is ${declared} and is not a multiple of ` +
        `maxToolsPerRound (${perRound}): the loop spends the total a ROUND at a time and refuses ` +
        'to run a round it cannot run whole, so the remainder is a round that pays for its ' +
        'provider dial and then runs none of its calls'
    )
  }
}

function assertToolDefinition(tool: unknown, index: number): void {
  const verdict = checkToolDefinition(tool)
  if (verdict.kind === 'ok') return
  const at = `config.ai.tools.registry[${index}]`
  if (verdict.field === 'definition') {
    fail(`[ai] ${at}${verdict.clause}`)
  }
  const named = (tool as { name?: unknown } | null)?.name
  const who = typeof named === 'string' && named.length > 0 ? ` (${named})` : ''
  fail(`[ai] ${at}${who}.${verdict.field}${verdict.clause}`)
}

/**
 * The conversation memory block, when present: the bounds are
 * positive integers, with `maxTurns` at least 1 (a zero-turn memory would store
 * but never replay). Presence of the block enables memory; the require-a-principal
 * posture is a runtime concern reported by the `ai_memory` doctor check, not a
 * config error.
 */
function assertMemoryConfig(memory: AIMemoryConfig | undefined): void {
  if (memory === undefined) return
  if (typeof memory !== 'object' || memory === null) {
    fail('[ai] config.ai.memory, when set, must be an object')
  }
  assertKnownKeys('config.ai.memory', memory, AI_CONFIG_KEY_SPECS.memory)
  assertBoundedInteger('memory.maxTurns', memory.maxTurns, MAX_AI_MEMORY_MAX_TURNS)
  assertBoundedInteger('memory.maxChars', memory.maxChars, MAX_AI_MEMORY_MAX_CHARS)
  assertBoundedInteger('memory.ttlMs', memory.ttlMs, MAX_AI_MEMORY_TTL_MS)
  // The at-rest key strategy: a validated union, never a source literal. The
  // default (`'app-key'`, today's behavior) needs no value; `'tenant-dek'` additionally
  // fails boot closed when the crypto peer is absent, which the provider asserts (the
  // config validator is pure and cannot resolve the container).
  if (
    memory.encryption !== undefined &&
    !(AI_MEMORY_ENCRYPTION_MODES as readonly string[]).includes(memory.encryption)
  ) {
    fail(
      `[ai] config.ai.memory.encryption, when set, must be one of ${AI_MEMORY_ENCRYPTION_MODES.join(
        ' | '
      )}`
    )
  }
}

/**
 * The append-only audit block, when present: `enabled` is the only knob
 * and must be a boolean. Audit is on by default (attribution is fail-closed), so a
 * host only sets this to opt out with `{ enabled: false }`.
 */
function assertAuditConfig(audit: AIAuditConfig | undefined): void {
  if (audit === undefined) return
  if (typeof audit !== 'object' || audit === null) {
    fail('[ai] config.ai.audit, when set, must be an object')
  }
  assertKnownKeys('config.ai.audit', audit, AI_CONFIG_KEY_SPECS.audit)
  if (audit.enabled !== undefined && typeof audit.enabled !== 'boolean') {
    fail('[ai] config.ai.audit.enabled, when set, must be a boolean')
  }
  // The read/query gate: a function, boot-checked for its TYPE only; its
  // return value is the request-time fail-closed gate, never inspected here.
  assertHostSeam('audit.authorizeAudit', audit.authorizeAudit, '(ctx, tenant) => boolean')
  if (audit.onAnomaly !== undefined && typeof audit.onAnomaly !== 'function') {
    fail('[ai] config.ai.audit.onAnomaly, when set, must be a function (anomaly) => void')
  }
  if (audit.anomaly !== undefined) {
    if (typeof audit.anomaly !== 'object' || audit.anomaly === null) {
      fail('[ai] config.ai.audit.anomaly, when set, must be an object { windowMs?, threshold? }')
    }
    assertKnownKeys('config.ai.audit.anomaly', audit.anomaly, AI_CONFIG_KEY_SPECS['audit.anomaly'])
    assertBoundedInteger('audit.anomaly.windowMs', audit.anomaly.windowMs, MAX_AI_ANOMALY_WINDOW_MS)
    assertBoundedInteger(
      'audit.anomaly.threshold',
      audit.anomaly.threshold,
      MAX_AI_ANOMALY_THRESHOLD
    )
  }
  if (audit.verify !== undefined) {
    if (typeof audit.verify !== 'object' || audit.verify === null) {
      fail('[ai] config.ai.audit.verify, when set, must be an object { schedule? }')
    }
    assertKnownKeys('config.ai.audit.verify', audit.verify, AI_CONFIG_KEY_SPECS['audit.verify'])
    // A cron string, never a source literal. Non-empty; the scheduler validates the
    // exact cron grammar, so here we only refuse an empty/non-string schedule.
    if (
      audit.verify.schedule !== undefined &&
      (typeof audit.verify.schedule !== 'string' || audit.verify.schedule.trim().length === 0)
    ) {
      fail('[ai] config.ai.audit.verify.schedule, when set, must be a non-empty cron string')
    }
  }
  if (
    audit.requireAnchoredVerify !== undefined &&
    typeof audit.requireAnchoredVerify !== 'boolean'
  ) {
    fail('[ai] config.ai.audit.requireAnchoredVerify, when set, must be a boolean')
  }
  if (
    audit.anchorMode !== undefined &&
    !(AI_AUDIT_ANCHOR_MODES as readonly string[]).includes(audit.anchorMode)
  ) {
    fail(
      `[ai] config.ai.audit.anchorMode, when set, must be one of ${AI_AUDIT_ANCHOR_MODES.join(', ')}`
    )
  }
  if (audit.replication !== undefined) {
    if (typeof audit.replication !== 'object' || audit.replication === null) {
      fail('[ai] config.ai.audit.replication, when set, must be an object { sink? }')
    }
    assertKnownKeys(
      'config.ai.audit.replication',
      audit.replication,
      AI_CONFIG_KEY_SPECS['audit.replication']
    )
    // Type only, like every other host seam here. Whether the destination is genuinely
    // write-once is exactly what this library cannot check, so it does not pretend to:
    // it checks that a sink is callable and leaves the immutability claim where it
    // belongs, with the operator who owns the bucket.
    if (audit.replication.sink !== undefined && typeof audit.replication.sink !== 'function') {
      fail(
        '[ai] config.ai.audit.replication.sink, when set, must be a function (batch) => Promise<{ receipt }>'
      )
    }
  }
}

/**
 * The resilience block, when present: each of `memory` / `idempotency` /
 * `rateLimit` / `companion` is an optional object whose only field is a `policy`
 * that must be `'fail-open'` or `'fail-closed'`. Absent fields default to today's
 * semantics, so a host only sets this to override a per-operation posture.
 */
function assertResilienceConfig(resilience: AIResilienceConfig | undefined): void {
  if (resilience === undefined) return
  if (typeof resilience !== 'object' || resilience === null) {
    fail('[ai] config.ai.resilience, when set, must be an object')
  }
  assertKnownKeys('config.ai.resilience', resilience, AI_CONFIG_KEY_SPECS.resilience)
  assertResiliencePolicyBlock('memory', resilience.memory)
  assertResiliencePolicyBlock('idempotency', resilience.idempotency)
  assertResiliencePolicyBlock('rateLimit', resilience.rateLimit)
  assertResiliencePolicyBlock('companion', resilience.companion)
}

/**
 * One `config.ai.resilience.<op>` block: an object whose optional `policy` is a valid
 * FailurePolicy.
 *
 * `name` is the four operations rather than `string`, which B3 narrowed and which is the whole
 * reason this function can consult a generated list at all: `resilience.${name}` is then a block
 * name the `Record` is total over, so a fifth operation added to `AIResilienceConfig` does not
 * compile here until it has a key list. With `string` the index resolves to nothing and the walk
 * would have had to be hand-written for the fourth time in this file.
 */
function assertResiliencePolicyBlock(
  name: 'memory' | 'idempotency' | 'rateLimit' | 'companion',
  block: { policy?: unknown } | undefined
): void {
  if (block === undefined) return
  if (typeof block !== 'object' || block === null) {
    fail(`[ai] config.ai.resilience.${name}, when set, must be an object`)
  }
  assertKnownKeys(`config.ai.resilience.${name}`, block, AI_CONFIG_KEY_SPECS[`resilience.${name}`])
  // READ OFF THE KERNEL'S OWN ARRAY, and this one was not a style question: the two equality
  // tests this replaces REFUSED `fail-open-announced`, a policy sol publishes, so a host that asked
  // for an announced open posture could not boot at all. Membership against `FAILURE_POLICIES` is
  // total by construction, and the message now names what the kernel admits rather than a pair of
  // literals this function remembered.
  if (
    block.policy !== undefined &&
    !(FAILURE_POLICIES as readonly unknown[]).includes(block.policy)
  ) {
    fail(
      `[ai] config.ai.resilience.${name}.policy, when set, must be one of ` +
        FAILURE_POLICIES.map((p) => `'${p}'`).join(', ')
    )
  }
}

/**
 * The provider-circuit block, when present. Every knob is optional and every default is a
 * named constant, so a host that only wants to widen the open window writes one field.
 *
 * The two rate fields are validated as proper fractions rather than positive integers,
 * and the two millisecond fields carry ceilings, because both classes of mistake are
 * silent otherwise: an `errorRateThreshold` of `5` (meaning "5 percent") can never be
 * exceeded, so the error arm would simply never trip, and an `openMs` of a day looks like
 * a working breaker while actually being an outage nobody is told about.
 */
function assertProviderCircuitConfig(circuit: AIProviderCircuitConfig | undefined): void {
  if (circuit === undefined) return
  if (typeof circuit !== 'object' || circuit === null) {
    fail('[ai] config.ai.providerCircuit, when set, must be an object')
  }
  assertKnownKeys('config.ai.providerCircuit', circuit, AI_CONFIG_KEY_SPECS.providerCircuit, {
    consequence:
      'leaves a breaker an operator believes is armed reading healthy and never tripping',
  })
  for (const flag of ['enabled', 'reroute'] as const) {
    if (circuit[flag] !== undefined && typeof circuit[flag] !== 'boolean') {
      fail(`[ai] config.ai.providerCircuit.${flag}, when set, must be a boolean`)
    }
  }
  if (circuit.rerouteResolver !== undefined && typeof circuit.rerouteResolver !== 'function') {
    fail('[ai] config.ai.providerCircuit.rerouteResolver, when set, must be a function')
  }
  assertBoundedInteger(
    'providerCircuit.windowMs',
    circuit.windowMs,
    MAX_AI_PROVIDER_CIRCUIT_WINDOW_MS
  )
  assertBoundedInteger(
    'providerCircuit.volumeThreshold',
    circuit.volumeThreshold,
    MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS
  )
  assertBoundedInteger(
    'providerCircuit.slowTtfbMs',
    circuit.slowTtfbMs,
    MAX_AI_PROVIDER_CIRCUIT_SLOW_TTFB_MS
  )
  assertBoundedInteger('providerCircuit.openMs', circuit.openMs, MAX_AI_PROVIDER_CIRCUIT_OPEN_MS)
  assertFraction('providerCircuit.errorRateThreshold', circuit.errorRateThreshold)
  assertFraction('providerCircuit.slowRateThreshold', circuit.slowRateThreshold)
}

/**
 * The third of the three: a rate expressed as a fraction, a finite number strictly inside 0 and 1.
 *
 * It is the one of the three this file already shipped, and B1 gave it a fourth call site rather
 * than a rewrite: `semanticCache.maxDistance` re-implemented this body byte for byte, which is why
 * the review read that field as ceiling-less when it is the most tightly bounded number in the
 * block.
 */
function assertFraction(label: string, value: unknown, note?: string): void {
  if (value === undefined) return
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value >= 1) {
    fail(
      `[ai] config.ai.${label}, when set, must be a fraction between 0 and 1 exclusive ` +
        `(0.05 means five percent, not 5)${note ? `. ${note}` : ''}`
    )
  }
}

/**
 * The injection block, when present: `classifier` must be a function (its
 * RETURN shape is a request-time gate, never inspected here); `onError` must be
 * `'open'` or `'closed'`; `scanRetrieved` must be a boolean.
 * Every branch routes through `fail()` (the single `guard.ai_config_invalid` choke).
 * The absent-classifier posture (structural boundary only) is the correct default,
 * surfaced by the `ai_injection` doctor check, not a config error.
 */
function assertInjectionConfig(injection: AIInjectionConfig | undefined): void {
  if (injection === undefined) return
  if (typeof injection !== 'object' || injection === null) {
    fail('[ai] config.ai.injection, when set, must be an object')
  }
  assertKnownKeys('config.ai.injection', injection, AI_CONFIG_KEY_SPECS.injection)
  if (injection.classifier !== undefined && typeof injection.classifier !== 'function') {
    fail('[ai] config.ai.injection.classifier, when set, must be a function (ctx, tenant, input)')
  }
  if (
    injection.onError !== undefined &&
    injection.onError !== 'open' &&
    injection.onError !== 'closed'
  ) {
    fail("[ai] config.ai.injection.onError, when set, must be 'open' or 'closed'")
  }
  assertBoundedInteger(
    'injection.classifierTimeoutMs',
    injection.classifierTimeoutMs,
    MAX_AI_INJECTION_CLASSIFIER_TIMEOUT_MS
  )
  if (injection.scanRetrieved !== undefined && typeof injection.scanRetrieved !== 'boolean') {
    fail('[ai] config.ai.injection.scanRetrieved, when set, must be a boolean')
  }
}

/**
 * The retrieval / RAG block, when present: `retrievalFilter` is the
 * per-user document ACL hook, so it must be a function; the bounds are
 * positive integers. The absent-hook posture (whole tenant corpus) is a
 * documented honest limit, surfaced by the `ai_retrieval_gate` doctor check, not
 * a config error.
 */
function assertRetrievalConfig(retrieval: AIRetrievalConfig | undefined): void {
  if (retrieval === undefined) return
  if (typeof retrieval !== 'object' || retrieval === null) {
    fail('[ai] config.ai.retrieval, when set, must be an object')
  }
  assertKnownKeys('config.ai.retrieval', retrieval, AI_CONFIG_KEY_SPECS.retrieval)
  if (retrieval.retrievalFilter !== undefined && typeof retrieval.retrievalFilter !== 'function') {
    fail('[ai] config.ai.retrieval.retrievalFilter, when set, must be a function (ctx, tenant)')
  }
  assertBoundedInteger('retrieval.defaultLimit', retrieval.defaultLimit, MAX_AI_RETRIEVAL_MAX_LIMIT)
  assertBoundedInteger('retrieval.maxLimit', retrieval.maxLimit, MAX_AI_RETRIEVAL_MAX_LIMIT)
  assertBoundedInteger('retrieval.maxQueryChars', retrieval.maxQueryChars, MAX_AI_MAX_QUERY_CHARS)
  assertBoundedInteger(
    'retrieval.maxContextItems',
    retrieval.maxContextItems,
    MAX_AI_MAX_CONTEXT_ITEMS
  )
  assertBoundedInteger(
    'retrieval.maxContextChars',
    retrieval.maxContextChars,
    MAX_AI_MAX_CONTEXT_CHARS
  )
}

/**
 * The async ingestion offload block. Nearly shape-only: almost everything the
 * offload could have been tuned by is already bounded elsewhere (the document by
 * `ingestionMaxBytes`, the deadline by `ingestionTimeoutMs`, the queue by
 * `config.queue`), and a knob duplicating one of those would be a second number
 * that could disagree with the first.
 *
 * `maxDocuments` is the exception because it bounds something none of those do:
 * how many documents ONE submit may admit at once, which is the multiplier on the
 * budget held and on the work the submit itself does.
 */
function assertIngestionConfig(ingestion: AIIngestionConfig | undefined): void {
  if (ingestion === undefined) return
  const at = '[ai] config.ai.embedding.ingestion'
  if (typeof ingestion !== 'object' || ingestion === null) {
    fail(`${at}, when set, must be an object`)
  }
  assertKnownKeys(
    'config.ai.embedding.ingestion',
    ingestion,
    AI_CONFIG_KEY_SPECS['embedding.ingestion']
  )
  if (ingestion.enabled !== undefined && typeof ingestion.enabled !== 'boolean') {
    fail(`${at}.enabled, when set, must be a boolean`)
  }
  assertBoundedInteger(
    'embedding.ingestion.maxDocuments',
    ingestion.maxDocuments,
    MAX_AI_BATCH_DOCUMENTS
  )
}

/**
 * The vector-store / embedding block, when present: a generic
 * OpenAI-compatible provider needs a key and a base URL (there is no default
 * public endpoint), the dimension is baked into the `vector(N)` column so it
 * must be a pgvector-indexable integer (1..2000), and the bounds are positive
 * integers.
 */
function assertEmbeddingConfig(
  embedding: AIEmbeddingConfig | undefined,
  selfHosted: readonly string[]
): void {
  if (embedding === undefined) return
  if (typeof embedding !== 'object' || embedding === null) {
    fail('[ai] config.ai.embedding, when set, must be an object')
  }
  // THE BLOCK B3 IS ABOUT, and the one a hand-written list would have broken. `AIEmbeddingConfig
  // extends AIProviderConfig`, so a list read off `node.members` carries twelve keys and not
  // seventeen, and `apiKey` is one of the five it drops while being REQUIRED and read nine lines
  // below. A walk against that list refuses every valid embedding config, and a guard diffing the
  // generated file against a fresh run of the same incomplete parse reads green throughout.
  // Heritage is resolved in the generator and asserted by name in the contract spec.
  assertKnownKeys('config.ai.embedding', embedding, AI_CONFIG_KEY_SPECS.embedding, {
    consequence:
      'can leave ingestion authorization unwired, which is the one host hook whose absence ' +
      'fails OPEN, so the writes succeed and nothing says they were never authorized',
  })
  if (typeof embedding.apiKey !== 'string' || embedding.apiKey.length === 0) {
    fail(
      '[ai] config.ai.embedding.apiKey must be a non-empty string (read it from the environment)'
    )
  }
  if (embedding.baseUrl === undefined) {
    fail(
      '[ai] config.ai.embedding.baseUrl is required (the OpenAI-compatible /embeddings endpoint)'
    )
  }
  assertEndpointUrl('config.ai.embedding.baseUrl', embedding.baseUrl, selfHosted)
  // B1: bounded already, with the ceiling written into the branch rather than passed to a
  // helper. What the number IS stays named, because "pgvector index limit" is the reason.
  assertBoundedInteger(
    'embedding.dimension',
    embedding.dimension,
    MAX_EMBEDDING_DIM,
    'that is the pgvector index limit'
  )
  assertBoundedInteger(
    'embedding.maxEmbeddingTokens',
    embedding.maxEmbeddingTokens,
    MAX_AI_MAX_EMBEDDING_TOKENS
  )
  assertBoundedInteger('embedding.maxChunkChars', embedding.maxChunkChars, MAX_AI_MAX_CHUNK_CHARS)
  assertBoundedInteger(
    'embedding.maxBatchChunks',
    embedding.maxBatchChunks,
    MAX_AI_MAX_BATCH_CHUNKS
  )
  assertBoundedInteger(
    'embedding.maxMetadataBytes',
    embedding.maxMetadataBytes,
    MAX_AI_MAX_METADATA_BYTES
  )
  assertBoundedInteger(
    'embedding.ingestionMaxBytes',
    embedding.ingestionMaxBytes,
    MAX_AI_INGESTION_MAX_BYTES
  )
  assertBoundedInteger(
    'embedding.ingestionTimeoutMs',
    embedding.ingestionTimeoutMs,
    MAX_AI_INGESTION_TIMEOUT_MS
  )
  assertIngestionConfig(embedding.ingestion)
  if (
    embedding.defaultModel !== undefined &&
    (typeof embedding.defaultModel !== 'string' || embedding.defaultModel.length === 0)
  ) {
    fail('[ai] config.ai.embedding.defaultModel, when set, must be a non-empty string')
  }
  if (
    embedding.provider !== undefined &&
    (typeof embedding.provider !== 'string' || embedding.provider.length === 0)
  ) {
    fail('[ai] config.ai.embedding.provider, when set, must be a non-empty string')
  }
  if (embedding.allowedModels !== undefined) {
    if (
      !Array.isArray(embedding.allowedModels) ||
      embedding.allowedModels.some((m) => typeof m !== 'string')
    ) {
      fail('[ai] config.ai.embedding.allowedModels must be an array of strings')
    }
  }
  assertHostSeam(
    'embedding.authorizeIngestion',
    embedding.authorizeIngestion,
    '(ctx, tenant) => boolean'
  )
  // Content-at-rest flags: booleans, default false. Enabling either requires the
  // crypto peer; the provider asserts that at boot (fail-closed) since this pure validator
  // cannot resolve the container. `encryptMetadata` additionally disables metadata-scoped
  // retrieval, enforced fail-closed at the query boundary (guard.ai_embedding_metadata_scope_conflict).
  if (embedding.encryptContent !== undefined && typeof embedding.encryptContent !== 'boolean') {
    fail('[ai] config.ai.embedding.encryptContent, when set, must be a boolean')
  }
  if (embedding.encryptMetadata !== undefined && typeof embedding.encryptMetadata !== 'boolean') {
    fail('[ai] config.ai.embedding.encryptMetadata, when set, must be a boolean')
  }
}

/** The per-key rate-limit block, when present, needs positive-integer limit + window. */
function assertRateLimit(rateLimit: AiConfig['rateLimit']): void {
  if (rateLimit === undefined) return
  if (typeof rateLimit !== 'object' || rateLimit === null) {
    fail('[ai] config.ai.rateLimit, when set, must be an object { limit, windowSeconds }')
  }
  assertKnownKeys('config.ai.rateLimit', rateLimit, AI_CONFIG_KEY_SPECS.rateLimit, {
    consequence: 'leaves the denial-of-wallet rail off while the config says it is on',
  })
  // Required first, then bounded, because the helpers return on `undefined` and a missing
  // field used to be reported as "must be a positive integer", which names the wrong mistake.
  for (const field of ['limit', 'windowSeconds'] as const) {
    if (rateLimit[field] === undefined) {
      fail(
        `[ai] config.ai.rateLimit.${field} is required when the block is set: a rate limit ` +
          `needs both a count and a window`
      )
    }
  }
  // Both were admitted inline with no ceiling, so `windowSeconds: 86_400` booted clean, and a
  // day-long window is not a rate limit: it is a quota, and `config.plans` is the quota rail this
  // package documents for that. Each field names its own bound rather than sharing a loop,
  // because they bound different quantities and a loop over two fields is where one of them
  // quietly inherits the other's.
  assertBoundedInteger('rateLimit.limit', rateLimit.limit, MAX_AI_RATE_LIMIT_REQUESTS)
  assertBoundedInteger(
    'rateLimit.windowSeconds',
    rateLimit.windowSeconds,
    MAX_AI_RATE_LIMIT_WINDOW_SECONDS,
    'past an hour this is a quota rather than a rate, and config.plans is the quota rail'
  )
}

/** The allow-list must be a non-empty array of non-empty strings. */
function assertAllowedProviders(allowedProviders: AiConfig['allowedProviders']): void {
  if (!Array.isArray(allowedProviders) || allowedProviders.length === 0) {
    fail('[ai] config.ai.allowedProviders must be a non-empty array (default-deny per tenant)')
  }
  for (const name of allowedProviders) {
    if (typeof name !== 'string' || name.length === 0) {
      fail('[ai] config.ai.allowedProviders entries must be non-empty strings')
    }
  }
}

/** A built-in provider that is allow-listed must carry a valid config block. */
function assertProviderBlock(
  name: (typeof BUILTIN_PROVIDERS)[number],
  block: AIProviderConfig | undefined,
  selfHosted: readonly string[]
): void {
  if (!block || typeof block !== 'object') {
    fail(`[ai] provider "${name}" is allow-listed but config.ai.${name} is missing`)
  }
  // Three blocks, one interface, three generated lists, which is why the block name is the config
  // path rather than the type: a field added to `AIProviderConfig` has to appear in `claude`,
  // `deepseek`, `kimi` AND `embedding` at once, and the contract spec goes red for all four.
  assertKnownKeys(`config.ai.${name}`, block, AI_CONFIG_KEY_SPECS[name])
  if (typeof block.apiKey !== 'string' || block.apiKey.length === 0) {
    fail(`[ai] config.ai.${name}.apiKey must be a non-empty string (read it from the environment)`)
  }
  if (
    block.defaultModel !== undefined &&
    (typeof block.defaultModel !== 'string' || block.defaultModel.length === 0)
  ) {
    fail(`[ai] config.ai.${name}.defaultModel, when set, must be a non-empty string`)
  }
  if (block.baseUrl !== undefined) {
    assertEndpointUrl(`config.ai.${name}.baseUrl`, block.baseUrl, selfHosted)
  }
  if (block.allowedModels !== undefined) {
    if (
      !Array.isArray(block.allowedModels) ||
      block.allowedModels.some((m) => typeof m !== 'string')
    ) {
      fail(`[ai] config.ai.${name}.allowedModels must be an array of strings`)
    }
  }
  if (block.apiVersion !== undefined && typeof block.apiVersion !== 'string') {
    fail(`[ai] config.ai.${name}.apiVersion must be a string`)
  }
}

/**
 * The kernel refusal codes that a `config.ai.selfHosted.origins` entry can cure.
 *
 * Everything else the pin refuses is refused for a reason no declaration
 * changes: link-local and cloud metadata are not model servers, CGN is a
 * carrier's network, and reserved and multicast are not places anything is
 * served from. Keyed on the code rather than re-derived from the host, because
 * the code is what the classifier already decided and a second derivation is how
 * boot ends up disagreeing with the transport.
 */
const DECLARABLE_HOST_REFUSALS: ReadonlySet<string> = new Set([
  'url_blocks_loopback',
  'url_blocks_private',
])

/**
 * Validate `config.ai.selfHosted` and return the origins it declares, normalized.
 *
 * Returns the list rather than just asserting on it because every endpoint check
 * downstream is judged against it, and a second walk of the same array is how the
 * declaration an operator wrote and the one the transport honors drift apart.
 * Absent means an empty list, which is the same thing as today: nothing is
 * exempt and every endpoint has to be public HTTPS.
 *
 * Strict on shape on purpose. An entry with a path, a query or credentials reads
 * to whoever wrote it like it narrows the grant to that path, and it does not:
 * matching is on the origin. Silently ignoring the extra would leave somebody
 * believing they permitted one route on a host when they permitted the host.
 */
function assertSelfHostedConfig(selfHosted: AISelfHostedConfig | undefined): readonly string[] {
  if (selfHosted === undefined) return []
  const at = '[ai] config.ai.selfHosted'
  if (typeof selfHosted !== 'object' || selfHosted === null) {
    fail(`${at}, when set, must be an object`)
  }
  assertKnownKeys('config.ai.selfHosted', selfHosted, AI_CONFIG_KEY_SPECS.selfHosted)
  if (!Array.isArray(selfHosted.origins) || selfHosted.origins.length === 0) {
    fail(
      `${at}.origins must be a non-empty array of exact origins ` +
        `(e.g. ['http://vllm.internal:8000']); remove the block if you have none`
    )
  }
  if (selfHosted.origins.length > MAX_AI_SELF_HOSTED_ORIGINS) {
    fail(
      `${at}.origins declares ${selfHosted.origins.length} origins, more than the ` +
        `${MAX_AI_SELF_HOSTED_ORIGINS} allowed. This list is the deployment's whole answer to ` +
        `which non-public endpoints it may dial, so it is meant to stay readable.`
    )
  }

  const normalized: string[] = []
  for (const entry of selfHosted.origins) {
    if (typeof entry !== 'string' || entry.length === 0) {
      fail(`${at}.origins entries must be non-empty strings`)
    }
    let url: URL
    try {
      url = new URL(entry)
    } catch {
      fail(`${at}.origins contains something that is not a URL: ${JSON.stringify(entry)}`)
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      fail(`${at}.origins entries must be http or https (got ${url.protocol} in ${entry})`)
    }
    if (url.username !== '' || url.password !== '') {
      fail(
        `${at}.origins must not carry credentials (${JSON.stringify(entry)}). Matching is on the ` +
          `origin, so the credentials would be ignored; put the key in the provider block.`
      )
    }
    if ((url.pathname !== '' && url.pathname !== '/') || url.search !== '' || url.hash !== '') {
      fail(
        `${at}.origins entries must be a bare origin with no path, query or fragment ` +
          `(${JSON.stringify(entry)}). Matching is on scheme + host + port, so anything after ` +
          `the host does not narrow the grant and would be silently ignored. Write ` +
          `${JSON.stringify(url.origin)} and put the path in the provider's baseUrl.`
      )
    }
    // An address literal can be judged right here, and must be: this is the one
    // shape of mistake that turns the block into the hole it is accused of being.
    // A HOSTNAME cannot be judged without DNS, so the transport judges that one,
    // off the same helper, and refuses to dial anything that resolves outside
    // loopback or a private range. Either way a declared public endpoint is
    // unreachable, so declaring one buys nothing.
    // A metadata endpoint reached by NAME is refused here rather than only by the
    // transport, because this list is what a reviewer reads to see which
    // non-public endpoints a deployment permits, and an operator-blessed
    // `metadata.google.internal` sitting in it is exactly the line that should
    // never have been writable.
    const asHttps = new URL(url.href)
    asHttps.protocol = 'https:'
    if (validateExternalHttpsUrl(asHttps.href) === 'url_blocks_metadata') {
      fail(
        `${at}.origins lists ${JSON.stringify(url.origin)}, a cloud metadata endpoint. That is ` +
          `never a model server, and declaring it would not make it reachable: the transport ` +
          `refuses it by name and by address.`
      )
    }
    // Node keeps the brackets on an IPv6 literal hostname, and `isIP` says no to
    // those, so strip them first. Same idiom as `residency_gate.ts`.
    const bareHost = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
    if (isIP(bareHost) !== 0 && !isInternalAddressLiteral(url.hostname)) {
      fail(
        `${at}.origins lists ${JSON.stringify(url.origin)}, which is not an address on your own ` +
          `network. This list exempts an origin from the pin's address rules, so it only accepts ` +
          `loopback and the private ranges (127.0.0.0/8, ::1, 10/8, 172.16/12, 192.168/16, ` +
          `fc00::/7). A public address needs no declaration because HTTPS to it already works, ` +
          `and cloud metadata and link-local are refused on purpose.`
      )
    }
    if (normalized.includes(url.origin)) {
      fail(`${at}.origins lists ${JSON.stringify(url.origin)} more than once`)
    }
    normalized.push(url.origin)
  }
  return normalized
}

/**
 * A configured endpoint must parse, and must be a PUBLIC HTTPS endpoint unless
 * the operator declared its origin in `config.ai.selfHosted.origins`.
 *
 * Two things need declaring, not one, and getting that wrong is what let a
 * deployment boot on a promise the transport would not keep. Plain HTTP is the
 * obvious case. The other is an HTTPS endpoint on an internal address:
 * `https://127.0.0.1:8443` sails through a scheme-only check and is then refused
 * by the pin on every single request, forever, as a non-retryable 400. Boot is
 * the only place that is cheap to notice.
 *
 * What boot can decide and the transport cannot: nothing, which is why this is
 * the smaller half. What the transport can decide and boot cannot: whether a
 * HOSTNAME resolves somewhere internal. That needs DNS, which is not reliably up
 * when config is validated, so a name is accepted here and judged there. An
 * address literal is judged in both places, off the same helper, so the two can
 * never reach different verdicts about the same string.
 */
function assertEndpointUrl(label: string, value: unknown, selfHosted: readonly string[]): void {
  if (typeof value !== 'string') {
    fail(`[ai] ${label} must be a string`)
  }
  let url: URL
  try {
    url = new URL(value)
  } catch {
    fail(`[ai] ${label} is not a valid URL: ${JSON.stringify(value)}`)
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    // Before anything that quotes `url.origin` back at the operator: a
    // non-special scheme has the literal origin "null", and an earlier version of
    // this message cheerfully told them to add the string "null" to their config.
    fail(
      `[ai] ${label} must be an http or https URL (got ${url.protocol} in ` +
        `${JSON.stringify(value)}). A missing scheme parses as one: "vllm.internal:8000" is read ` +
        `as the scheme "vllm.internal:", so write "http://vllm.internal:8000".`
    )
  }

  if (selfHosted.includes(url.origin)) return

  // What would the pin make of this, syntactically? `null` means an ordinary
  // public HTTPS endpoint that needs nothing from anybody. Asking the kernel's
  // own classifier rather than re-deriving a subset of it is what stops boot from
  // being lenient about a class the transport refuses: an earlier version here
  // only knew about loopback and private, so `https://169.254.169.254` booted
  // green and then answered 400 on every request for the life of the process.
  if (validateExternalHttpsUrl(value) === null) return

  // Refused. There are two refusals with two different fixes, and telling them
  // apart is the difference between an operator adding one config line and an
  // operator chasing a certificate for an address that can never have one.
  //
  // Judge the HOST with the scheme normalised away. On an http URL the scheme
  // check fires first and hides what the host is, so `http://metadata.google.internal`
  // read as "just needs https" and boot cheerfully told the operator to declare
  // the cloud metadata endpoint, which the transport then refuses forever.
  const asHttps = new URL(url.href)
  asHttps.protocol = 'https:'
  const hostVerdict = validateExternalHttpsUrl(asHttps.href)
  const bareHost = url.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '')
  // A literal is judged by the predicate the TRANSPORT will use, so the two
  // cannot disagree. A name cannot be judged without DNS, so it is judged by
  // what the kernel's classifier already said about it: unknown names are
  // declarable, `localhost` is declarable, and the metadata hosts are not.
  const declarable =
    isIP(bareHost) !== 0
      ? isInternalAddressLiteral(url.hostname)
      : hostVerdict === null || DECLARABLE_HOST_REFUSALS.has(hostVerdict)
  if (!declarable) {
    fail(
      `[ai] ${label} points at ${JSON.stringify(url.origin)}, an address the SSRF pin refuses and ` +
        `that config.ai.selfHosted.origins cannot exempt: link-local, carrier-grade NAT, ` +
        `multicast, reserved and cloud-metadata addresses are never a model endpoint. Only ` +
        `loopback and the private ranges can be declared.`
    )
  }
  fail(
    `[ai] ${label} ${url.protocol === 'http:' ? 'is plain HTTP' : 'is not a public HTTPS endpoint'}` +
      `, so it has to be declared. Add ${JSON.stringify(url.origin)} to ` +
      `config.ai.selfHosted.origins to say the address is infrastructure you run, or point the ` +
      `endpoint at a public HTTPS URL. Declaring it does not switch the guard off: the origin ` +
      `still has to RESOLVE to a loopback or private address, so a public endpoint gains nothing ` +
      `by being declared and can never be reached over cleartext.`
  )
}

/**
 * A tunable numeric knob, when present, must be a positive integer no larger than `max`.
 *
 * B1 (D10-I1): ONE OF THE THREE WAYS THIS FILE ADMITS A NUMBER, and the only one for a quantity
 * with a floor of one. The file offered six, plus the option of writing the check inline, which
 * eighteen lines took. `assertPositiveInteger`, `assertDocumentBound`, `assertBound` and
 * `assertExtractBound` are deleted, and deleting the first is the mechanism rather than the
 * tidying: its twenty-four call sites stop resolving, so each one has to name a ceiling to
 * compile again, and `assertBoundedInteger('x', v)` does not typecheck because the third
 * parameter is required. "A knob admitted with no ceiling" has no spelling left.
 *
 * `max` is an identifier whose declaration is a `const` named `MAX_*`, never a literal, which
 * `check-ai-config-bounds.mjs` holds. What that buys is that changing a bound is a change to
 * `constants.ts`, where the number has a docblock saying what it is for, rather than a digit
 * somewhere in two thousand lines of validator.
 */
function assertBoundedInteger(label: string, value: unknown, max: number, note?: string): void {
  if (value === undefined) return
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > max) {
    fail(`[ai] config.ai.${label} must be a positive integer <= ${max}${note ? `; ${note}` : ''}`)
  }
}

/**
 * The second of the three: an integer inside an explicit range, for the knobs whose floor is not
 * one.
 *
 * Two fields need it and both would otherwise be written inline, which is how they were written:
 * `outputDlp.overlapChars` admits zero, meaning no retained tail, and an image signature clause's
 * `offset` admits zero, meaning the first byte. Folding them into the helper above by pretending
 * their floor is one would refuse a configuration that works today, and leaving them inline is the
 * free choice this invariant exists to remove.
 */
function assertRange(label: string, value: unknown, min: number, max: number, note?: string): void {
  if (value === undefined) return
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    fail(
      `[ai] config.ai.${label} must be an integer between ${min} and ${max}${note ? `; ${note}` : ''}`
    )
  }
}

/**
 * A list a request path walks, bounded at boot by a named ceiling.
 *
 * The same argument as the numeric helper one level down: a list whose length nothing bounds is a
 * per-request cost nobody chose, and the two that reach a hot path are the static tool registry,
 * read on every tool-bearing request, and an obligation's requirement list, walked on every chat,
 * embed and retrieve. It refuses a duplicate too, because a duplicate is harmless to match and a
 * sign the list was edited twice, which is the posture `models.tasks.requires` already took.
 */
function assertBoundedList(label: string, value: unknown, max: number): void {
  if (value === undefined) return
  if (!Array.isArray(value)) {
    fail(`[ai] config.ai.${label}, when set, must be an array`)
  }
  if (value.length > max) {
    fail(`[ai] config.ai.${label} declares ${value.length} entries, past the ${max} ceiling`)
  }
}

/**
 * A host seam, when present, is one of its two shapes: a function, or an object with a `run`
 * method. One judge for all four seam fields, because four copies of this test are four chances
 * for one of them to admit a shape the invocation site cannot run.
 *
 * W4 is why it is no longer `typeof === 'function'`. The seam type is a union precisely so that
 * the field is NOT callable, and a boot check admitting only the function arm would refuse the
 * shape `hostSeam()` mints, which is the one this package’s own doubles use. Both arms are run
 * at the single invocation site, so both are admitted here, and nothing else is: a bare object
 * with no `run` is exactly the state worth refusing at boot, because at request time it is a
 * `seam.run is not a function` 500 in the middle of an authorization decision.
 */
function assertHostSeam(label: string, value: unknown, shape: string): void {
  if (value === undefined) return
  if (typeof value === 'function') return
  if (typeof value === 'object' && value !== null) {
    if (typeof Reflect.get(value, 'run') === 'function') return
  }
  fail(
    `[ai] config.ai.${label}, when set, must be a host seam: a function ${shape}, or an ` +
      'object with a `run` method of that shape (see `hostSeam()`)'
  )
}

/**
 * The per-tenant residency hook, when present, must be a host seam. Its return shape
 * (`{mode:'local-only'}` | `{allowedProviders}`) is resolved and validated at request time,
 * fail-closed, by the residency gate; a malformed return there refuses remote egress rather than
 * aborting the boot.
 */
function assertResidencyConfig(residency: AiConfig['residency']): void {
  assertHostSeam('residency', residency, '(tenant) => residency posture')
}
