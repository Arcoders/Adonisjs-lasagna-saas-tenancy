export {
  defineAiConfig,
  defineExtractSchema,
  defineModelCatalog,
  defineObligation,
  defineRegulatoryProfile,
  hostSeam,
} from '../config/define_config.js'
// The preset table and its names. Exported so a host can read what a preset name
// actually turns on from its own editor, instead of taking a docs table on trust.
// The table is frozen at every level: it is public and it is read at expansion
// time, so a mutable one would let a single assignment turn `hardened` into its
// opposite with the word still sitting in the config file.
export { AI_PRESETS } from '../config/constants.js'
export type { AiPreset } from '../config/constants.js'
// A6's anchor posture: `config.ai.audit.anchorMode` is a closed vocabulary, so a host needs the
// name to annotate the value with, and the published config block already carries the field.
export { AI_AUDIT_ANCHOR_MODES, AI_AUDIT_ANCHOR_MODE_DEFAULT } from '../config/constants.js'
export type { AiAuditAnchorMode } from '../config/constants.js'
// The two blocks a preset writes, plus two more the golden had been reporting as
// unreachable for the same reason the cost surface was: a host could see the shape
// through `AiConfig` but had no name to annotate a variable with. `hardened` writes
// into `injection` and `outputDlp`, so those two matter most here.
export type {
  AIInjectionConfig,
  AIMemoryConfig,
  AIOutputDlpConfig,
  AIProviderCircuitConfig,
} from '../config/define_config.js'
// The closed vocabularies behind `outputDlp`, so a host can name a detector or an
// action instead of writing a bare string and finding out at boot.
export { AI_DLP_ACTIONS, AI_DLP_DETECTORS } from '../config/constants.js'
export type { AiDlpAction, AiDlpDetector } from '../config/constants.js'
// The two hooks those blocks hang on. Exporting a config block whose one interesting
// field is a function type a host cannot name would leave the block half-published:
// the shape readable, the thing you actually have to write still guesswork.
export type {
  InjectionClassifier,
  InjectionVerdict,
  RerouteResolver,
} from '../config/define_config.js'
export type {
  AiConfig,
  AIAuditConfig,
  AIEmbeddingConfig,
  AIProviderConfig,
  AIProviderName,
  AIRetrievalConfig,
  AISelfHostedConfig,
  AIToolAuthorizer,
  AIToolHostDefinition,
  AIToolResolver,
  AIToolsConfig,
  MultitenancyConfigWithAi,
  RetrievalFilter,
  RetrievalScope,
  ToolContext,
  ToolScope,
} from '../config/define_config.js'
// The cost surface, which `AiConfig.cost` already exposes structurally but which a
// host had no way to IMPORT: writing a price book meant inferring its return shape
// from a docs table. The api-extractor golden said so out loud, as a forgotten-export
// note on the published AiConfig.
export type { AICostConfig, ModelPrice, ModelPriceResolver } from '../config/define_config.js'
// The shared answer cache. Exported for the same reason as the cost surface above,
// and with more at stake: a host typing this block is deciding whether its tenants'
// users may receive each other's answers, and it should be able to read the contract
// it is agreeing to from its own editor rather than from a table.
export type { AiSemanticCacheConfig } from '../config/define_config.js'
// Image input. The seam types are here rather than importable only in theory: a
// host cannot write `preparer` without `ImagePreparer`, and the AICostConfig
// omission the golden caught taught that "reachable from AiConfig" is not the
// same as "a host can import it".
export type {
  AIVisionConfig,
  AIImageSignature,
  AIImageSignatureClause,
} from '../config/define_config.js'
export type { ImagePreparer, ImagePrepareRequest, PreparedImage } from '../config/image_preparer.js'
// Same reasoning for the document seam: a host cannot write `paginator` without
// `DocumentPaginator`, and it cannot implement one without the page union.
export type {
  DocumentPaginator,
  DocumentPaginateRequest,
  DocumentPage,
  PaginatedDocument,
} from '../config/document_paginator.js'
export { DOCUMENT_PAGINATOR_CONTRACT_VERSION } from '../config/document_paginator.js'
export { IMAGE_PREPARER_CONTRACT_VERSION } from '../config/image_preparer.js'
// The refusal vocabulary is published OPEN (§5D): a host renders these, and a
// reason added in a later version must reach an existing default branch rather
// than a compile error.
//
// M3's CLOSED TWIN IS PUBLISHED AS A PAIR, and the shape is this package's own rather than a new
// one: `AI_ERROR_CODES` with `AIErrorCode` below is exactly it, one array and its member type. It
// is forced before it is chosen, because the open alias now reads
// `AIImageRejectCode | (string & {})` and api-extractor reports `ae-forgotten-export` first for
// the type and then for the array the type is derived from. The alternative measured and rejected
// was keeping the open union written out inline beside the array: the compiler cannot hold two
// such lists against each other, since `(string & {})` absorbs every literal, so the agreement
// would rest on nothing, which is worse than a published name.
//
// Useful rather than merely forced, both halves. A host switching on refusals wants the closed
// half with its `default` kept, which is what the open union is documented for, and a host
// rendering them wants the list. `16-images.md` calls M3 additive at the published surface and did
// not predict these two names; what it predicted is that no existing name moves, and none does.
export { AI_IMAGE_REJECT_CODES } from '../images/image_gate.js'
export type {
  AIImageRejectCode,
  AIImageRejectReason,
  AIVisionRefusal,
  ImageDimensions,
} from '../images/image_gate.js'
// M1's PUBLISHED-SURFACE MOVEMENT, and it is the second deliberate break in this release:
// `03-public-surface.md` counts exactly one, the two refusal unions opened outward, and this is a
// movement of published text. The user's decision of 2026-11-23 is section 8's recommendation,
// taken in the same minor with `api-extractor run --local` in the same change, with the
// reconciliation left to them exactly as `05-egress.md` does for its own second movement.
//
// WHAT BREAKS, IN ONE SHAPE: a host minting its own `AIImagePart` and handing it to `aiMessage`
// stops compiling, and its route is `admitPreparedPart`, published here beside the type. A host
// that only READS parts is unaffected, a branded part being assignable to `AIImagePart`, and
// `AIImageRejectReason` stays open so the new refusal codes are source compatible. Both config
// fields are optional.
//
// THE MOVEMENT IS EIGHT NAMES AND NOT TWO, which is measured rather than predicted and is the
// thing to reconcile. `16-images.md` names two, `aiMessage` narrowed and `admitPreparedPart`
// exported. api-extractor then asks for every name a published signature can reach, and the
// closure is the admission's whole vocabulary: the part extends the geometry, the verdict carries
// the refusal, the refusal carries the fault, and the options take the resolved settings, which a
// host obtains through `resolveVisionSettings`.
//
// Published rather than narrowed, deliberately. The alternative measured was publishing the TYPE
// and keeping the constructor internal, and that is a break whose documented route does not exist:
// a host whose `aiMessage` call stops compiling would have no way to mint the value it now needs.
// A wider surface that can be used beats a narrower one that cannot.
export { admitPreparedPart, resolveVisionSettings } from '../images/image_gate.js'
export type {
  AdmittedImageGeometry,
  AdmittedImagePart,
  AdmittedPartVerdict,
  AIImageRefusal,
  ImageFault,
  VisionSettings,
} from '../images/image_gate.js'
// Structured output. Same reasoning as the image seam: a host cannot write
// `parseOutput` without `OutputParser`, and cannot declare a schema whose exact
// fields mean anything without the compiler that checks them.
export type { AIExtractConfig, AIExtractPromptTurn } from '../config/define_config.js'
export type { OutputParser, OutputParseRequest } from '../config/output_parser.js'
export { OUTPUT_PARSER_CONTRACT_VERSION } from '../config/output_parser.js'
// Reference resolution, for the same reason again: a host cannot write
// `resolveReference` without the seam's own types, and `AIExtractConfig` names it,
// so leaving it unexported would publish an option nobody can implement.
export type {
  AIReference,
  AIReferenceContext,
  AIReferenceResolver,
} from '../config/reference_resolver.js'
export { REFERENCE_RESOLVER_CONTRACT_VERSION } from '../config/reference_resolver.js'
export type {
  AIFieldPredicate,
  AIFieldPredicateCheck,
  AIFieldPredicateContext,
} from '../config/field_predicate.js'
export { FIELD_PREDICATE_CONTRACT_VERSION } from '../config/field_predicate.js'
export type {
  AIExtractReviewCheck,
  AIExtractReviewContext,
  AIExtractReviewRule,
  AIExtractReviewSummary,
} from '../config/review_rule.js'
export { EXTRACT_REVIEW_CONTRACT_VERSION } from '../config/review_rule.js'
// The model catalog. A host cannot write a resolver without the entry type, and
// cannot declare a model's status without the union that says which four words
// mean something. Same reasoning as the image and parser seams above.
export type {
  AIModelRouteConfig,
  AIModelsConfig,
  AITaskDeclaration,
} from '../config/define_config.js'
export type {
  AiModelCapability,
  AiModelStatus,
  AiRouteCriterion,
  ModelCatalog,
  ModelCatalogEntry,
  ModelCatalogRequest,
  ModelCatalogResolver,
} from '../config/model_catalog.js'
export { AI_ROUTE_CRITERIA, MODEL_CATALOG_CONTRACT_VERSION } from '../config/model_catalog.js'
// Published OPEN (§5D), like the image gate's reject reasons: a host renders
// these in an operator view, and a reason added later must land on an existing
// default branch rather than break a build.
export type { ModelCatalogRejectReason } from '../egress/model_catalog.js'
// The router's own vocabulary. A host reads these off an operator view that
// explains a routing decision, so they are published for the same reason the
// catalog's reject reasons are, and are open for the same reason. `routeModel`
// itself is NOT exported: it is a decision this package makes on a request path,
// not a helper a host calls, and publishing it would make the seams it judges
// through part of the public contract.
// `AiOperationName` rides along because `AiTaskName` is a union WITH it: published
// without it, a host switching on a task name has a type it cannot spell half of,
// which the api-extractor golden reports as a forgotten export and is right to.
export type { AiOperationName } from '../async/idempotency.js'
export type { AiTaskName, TaskRejectReason } from '../async/task_requirements.js'
// `AiRouteRejectReason` rides along for the same reason `AiOperationName` does:
// `RouteRejectReason` is a union WITH it, so publishing only the open half gives a
// host a type it cannot spell the closed half of, which the api-extractor golden
// reports as a forgotten export and is right to.
export type {
  AiRouteRejectReason,
  RouteRejectReason,
  RouteRejection,
} from '../egress/model_router.js'
// And the array itself, because the type is derived FROM it: published without it,
// the golden renders `AiRouteRejectReason` as an indexed access into a symbol a host
// cannot import, which is a contract nobody can read. Same shape as `AI_ROUTE_CRITERIA`.
export { AI_ROUTE_REJECT_REASONS } from '../egress/model_router.js'
export { compileExtractSchema } from '../extraction/extract_schema.js'
export type { CompiledExtractSchema, ExtractSchema } from '../extraction/extract_schema.js'
export type { StructuredOutputRejection } from '../extraction/structured_output.js'
export type {
  AIComplianceConfig,
  ApplicableProfilesResolver,
  Obligation,
  ObligationRequirement,
  RegulatoryProfile,
} from '../config/define_config.js'
export type { AiAuditRow, AiAuditEntry } from '../audit/ai_audit_writer.js'
// The two vocabularies `AiAuditRow` is written in terms of. Published because the
// type is: without them a host reads `AiAuditRow['op']` and finds it pointing at
// symbols it cannot name, which the api-extractor golden reports as a forgotten
// export and is right to. They also happen to be exactly what a host building an
// audit filter needs, and reading them beats hand-keeping a third copy, which is
// the mistake this pair exists to have stopped making.
export { AI_AUDIT_OPS, AI_AUDIT_OUTCOMES } from '../audit/ai_audit_writer.js'
export { assertAiConfig } from '../config/validate_config.js'
// The capability manifest is public surface: a host authoring a regulatory profile
// needs the id union to type it, and a tool that generates profiles needs the
// descriptors. The evaluator and the engine stay internal; a host never calls them.
export {
  AI_CAPABILITY_IDS,
  AI_CAPABILITY_MANIFEST,
  AI_CAPABILITY_MANIFEST_VERSION,
} from '../compliance/capabilities.js'
export type { CapabilityDescriptor, CapabilityId } from '../compliance/capabilities.js'
// The three id unions `CapabilityDescriptor`'s arms are keyed by. They are published for
// the reason stated at the `export type` block further down this file and for no other: a
// published signature may name a type only if the host that has to read it can name the
// type too, and api-extractor reports exactly that as `ae-forgotten-export`. Narrowing
// each arm's `id` is what makes `decidedBy: 'host'` on a decided capability a compile
// error rather than a scan finding, so the surface is the price of the mechanism.
// `CapabilityDescriptorBase` joins them for the same reason and not because a host has
// any use for the name: the alternative is spelling the six shared fields out in all
// three arms, and three copies of a documented field is how the copies stop agreeing.
export type {
  AttestedLibraryCapabilityId,
  CapabilityDescriptorBase,
  DecidedCapabilityId,
  EnforceCapabilityId,
  HostEvidencedCapabilityId,
} from '../compliance/capabilities.js'
export { DEFAULT_AI_PROVIDER, DEFAULT_HEARTBEAT_MS } from '../config/constants.js'

export { AI_CONTRACT_VERSION } from '../runtime/contract_version.js'
export { default as AIProviderRegistry } from '../egress/ai_provider_registry.js'
export { default as EmbeddingProviderRegistry } from '../egress/embedding_provider_registry.js'
export { resolveTenantProviderSelection } from '../egress/tenant_provider_selection.js'
export type { TenantProviderSelection } from '../egress/tenant_provider_selection.js'
export { default as AIException, AI_ERROR_CODES } from '../runtime/ai_exception.js'
export type { AIErrorCode } from '../runtime/ai_exception.js'
export type {
  AICapabilities,
  AIContentPart,
  AIContentPartKind,
  AIImagePart,
  AIMessage,
  AIProbeReason,
  AIProviderContract,
  AIProviderProbe,
  AIStreamRequest,
  AITextPart,
  AIToolCall,
  AIToolDefinition,
  StreamFragment,
} from '../config/ai_provider_contract.js'
// A custom provider reports why its model stopped by yielding one STOP_EVENT
// fragment carrying a disposition. Only the two names it takes to emit one are
// published; which vendor word maps to which disposition is the shipped dialects'
// business, and a host provider knows its own vocabulary better than we do.
export { STOP_EVENT } from '../egress/wire/stop_reason.js'
export type { AiStopDisposition } from '../egress/wire/stop_reason.js'
// The single constructor that can mint a message whose `content` and `parts`
// agree (I14), plus the narrowing helpers a host reads parts with. Published so
// a host building a turn is never tempted to assemble the object literal itself.
export {
  aiMessage,
  isImagePart,
  isTextPart,
  messageImageParts,
  projectPartsText,
  requestImageParts,
} from '../runtime/content_parts.js'
export type { AiMessageOptions } from '../runtime/content_parts.js'
export type {
  AIEmbeddingCapabilities,
  AIEmbeddingProviderContract,
  AIEmbeddingRequest,
  AIEmbeddingResult,
} from '../config/ai_embedding_contract.js'

export { default as ClaudeProvider } from '../egress/providers/claude_provider.js'
export {
  default as OpenAICompatibleProvider,
  DeepSeekProvider,
  KimiProvider,
} from '../egress/providers/openai_compatible_provider.js'
export type { OpenAICompatibleParams } from '../egress/providers/openai_compatible_provider.js'
// `aiProviderDeps` joins the pair because a host that writes its own provider
// builds the deps itself, and the satellite never touches that object: without it
// a host provider quietly dials through the default deps and is refused by the
// pin at a self-hosted endpoint the operator had correctly declared. The
// adversarial panel found exactly that, against a running listener.
export {
  HttpAiProvider,
  aiProviderDeps,
  defaultAiProviderDeps,
} from '../egress/providers/base_provider.js'
export type { AIProviderDeps } from '../egress/providers/base_provider.js'
// `BudgetedByteSource` rides along for the reason `AiOperationName` does, and the
// api-extractor golden is what said so: `HttpAiProvider.parseBody` is `protected
// abstract` and W1 widened its parameter to this type, so the name is reachable from
// a published declaration and a host overriding `parseBody` cannot spell its own
// signature without it. Publishing the NAME gives a host nothing it can construct,
// because the brand key stays unexported, which is the same arrangement sol uses for
// `PlatformSession`: a host may accept one and hand it to a parser, never mint one.
// W1 calls the widening additive and it is, for the bivariance reason the method's own
// docblock gives; what it did not predict is that the type has to be nameable.
// `WireMint`, `WireAccumulator` and `SseFrameBuffer` ride along because the alias names
// the first and the first names the other two. All three are interfaces with no exported
// implementation, so what a host gains is the ability to spell a signature and nothing
// else. `WireBudget`, the class that can MINT a branded source, is deliberately absent.
export type { BudgetedByteSource, WireMint, SseFrameBuffer } from '../egress/wire/wire_budget.js'
export type { WireAccumulator } from '../runtime/wire_accumulator.js'
export { buildRetrievalContext } from '../retrieval/context_builder.js'
export { default as OpenAICompatibleEmbeddingProvider } from '../egress/providers/openai_compatible_embedding_provider.js'
export type { OpenAiEmbeddingParams } from '../egress/providers/openai_compatible_embedding_provider.js'

// The mount function itself lives on the './routes' subpath (it imports the
// Adonis router/app/logger service singletons, and THIS barrel must stay safe
// to import from config/multitenancy.ts, which loads before boot). Only the
// erased type surface is re-exported here.
export type {
  AiMiddlewareEntry,
  // B6 of `13-config-boot.md`. These two are reached by `parseAiMiddleware`'s published return
  // type, and api-extractor demands every name a published signature reaches: without them the
  // golden ships an `ae-forgotten-export` warning about `AiMiddlewareParse`, which is the shape
  // `03-public-surface.md` section 2a names and the one the gate refuses to write. B2 hit the
  // identical thing one rail earlier with `RetrievalLimit`, which had to publish from two entries
  // without any ABI row predicting it, so the lesson transfers: publishing a function publishes
  // its vocabulary.
  AiMiddlewareParse,
  AiMiddlewareParseFailure,
  AiRouteMiddleware,
  AiRouteOperation,
  MultitenancyAiRoutesOptions,
} from './mount_gate.js'
export {
  aiMembershipGateRisk,
  isAbsentAiMiddleware,
  // B6 of `13-config-boot.md`, and the user's decision 3 of its section 8. Published BESIDE
  // the boolean rather than instead of it: `isAbsentAiMiddleware` is already part of the
  // surface and answers a real question, and leaving only the boolean is what forces a host
  // pre-checking a chain to read "absent" for "malformed".
  parseAiMiddleware,
} from './mount_gate.js'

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
// raised 23 names and each pass after it raised what the previous one revealed.
//
// They are `export type` and never `export`, so the RUNTIME surface does not move: what a host could
// import before these lines is what it can import after. What changes is that a signature naming one
// of these is nameable by the host that has to satisfy it, which is the only reason a published
// signature may mention a type at all.
export type {
  CapabilityParam,
  CapabilityParamSpec,
  CapabilityParamType,
} from '../compliance/capabilities.js'
export type {
  AIAnomalyConfig,
  AIAnomalySummary,
  AIAuditReplicationConfig,
  AICompanionConfig,
  AIDocumentsConfig,
  AIIngestionConfig,
  AIResilienceConfig,
  CompanionHandoffAuthorizer,
  HostSeam,
  HostSeamFunction,
  HostSeamRunner,
  RedactOutput,
  ResidencyPosture,
  ResidencyResolver,
  ResidencySeam,
  TenantAccessSeam,
} from '../config/define_config.js'
/**
 * A7's key seam. The provider installs the material from `AI_AUDIT_PRINCIPAL_MAC_KEY` at boot, and
 * this is the door for a host whose secret lives somewhere an environment variable cannot reach: a
 * vault client, a KMS, a file read at startup. Installing replaces the keyring and clears the
 * derived-key cache, so a host that calls it in its own provider cannot end up MACing under
 * material it has since rotated away from.
 */
export { installAiPrincipalMacKeyring } from '../audit/audit_seam.js'
export type { AiPrincipalMacKeyring } from '../audit/audit_seam.js'

export type {
  AiAuditReplicationBatch,
  AiAuditReplicationSink,
  // A7. The root entry publishes `AiAuditRow` through the writer, and the row names both of these:
  // the digest's brand and the version that says which derivation produced it.
  AI_PRINCIPAL_HASH_VERSIONS,
  AiPrincipalHashVersion,
  PrincipalMac,
} from '../audit/audit_seam.js'
export type { FenceNeutralizationStats } from '../retrieval/context_builder.js'
export type { ExtractPathStep, ReferenceField } from '../extraction/extract_schema.js'
export type { AiCompanionRouteOptions } from './mount_gate.js'
export type { AI_AUDIT_FIELDS_VERSIONS, AiAuditFieldsVersion } from '../audit/ai_audit_writer.js'
export type { VectorMatch } from '../retrieval/vector_store_service.js'
/** B2's brand. See the longer note in `src/async/index.ts`: the type is published and the mint is not. */
export type { RetrievalLimit } from '../retrieval/retrieval_limit.js'
