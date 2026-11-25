export { default as MockAIProvider } from './mock_ai_provider.js'
export type { MockAIProviderOptions } from './mock_ai_provider.js'
export { default as MockEmbeddingProvider } from './mock_embedding_provider.js'
export type { MockEmbeddingProviderOptions } from './mock_embedding_provider.js'
export { checkAIProviderConformance, checkAIEmbeddingProviderConformance } from './conformance.js'
export { checkImagePreparerConformance, checkImagePreparerBehavior } from './conformance.js'
export type { ImagePreparerFixtures } from './conformance.js'
export { checkOutputParserConformance, checkOutputParserBehavior } from './conformance.js'
export type { OutputParserFixtures } from './conformance.js'
export { checkModelCatalogConformance, checkModelCatalogBehavior } from './conformance.js'
export { checkDocumentPaginatorConformance, checkDocumentPaginatorBehavior } from './conformance.js'
export type { DocumentPaginatorFixtures } from './conformance.js'
export type { ModelCatalogFixtures } from './conformance.js'
export { resetAiProviderCircuit } from './reset_provider_circuit.js'
// Scoring for the evaluation tier. Public because a host's own corpus is the only
// honest way to choose between models, and the choosing happens in the host.
export {
  scoreExtraction,
  aggregateEvalScores,
  countFields,
  evalPrecision,
  evalRecall,
  evalF1,
} from './eval_score.js'
export type {
  EvalComparison,
  EvalOutcome,
  EvalExpectation,
  EvalCounts,
  EvalFieldScore,
  EvalDocumentScore,
  EvalReport,
} from './eval_score.js'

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
// raised 36 names and each pass after it raised what the previous one revealed.
//
// They are `export type` and never `export`, so the RUNTIME surface does not move: what a host could
// import before these lines is what it can import after. What changes is that a signature naming one
// of these is nameable by the host that has to satisfy it, which is the only reason a published
// signature may mention a type at all.
// K1 (D12-I1) ADDS `AIVisionConfig` TO THIS SET, and what put it here is the mechanism the block
// above describes rather than a judgement: `ImagePreparerFixtures` gained a required
// `config: AIVisionConfig`, so api-extractor wrote `ae-forgotten-export` into the golden and
// ABI-02 refused the run. A host has to satisfy that field, so a host has to be able to name its
// type. Publishing a field publishes its vocabulary, which is what B5 measured for
// `parseAiMiddleware` and B2 for `RetrievalLimit`.
export type {
  AIImageSignature,
  AIImageSignatureClause,
  AIProviderName,
  AIVisionConfig,
} from '../config/define_config.js'
export type {
  CompiledExtractSchema,
  ExtractPathStep,
  ReferenceField,
} from '../extraction/extract_schema.js'
export type { AiStopDisposition } from '../egress/wire/stop_reason.js'
export type {
  AIEmbeddingCapabilities,
  AIEmbeddingProviderContract,
  AIEmbeddingRequest,
  AIEmbeddingResult,
} from '../config/ai_embedding_contract.js'
export type {
  AICapabilities,
  AIContentPart,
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
export type {
  DocumentPage,
  DocumentPaginateRequest,
  DocumentPaginator,
  PaginatedDocument,
} from '../config/document_paginator.js'
export type { ImagePrepareRequest, ImagePreparer, PreparedImage } from '../config/image_preparer.js'
export type {
  AiModelCapability,
  AiModelStatus,
  ModelCatalog,
  ModelCatalogEntry,
  ModelCatalogRequest,
  ModelCatalogResolver,
} from '../config/model_catalog.js'
export type { OutputParseRequest, OutputParser } from '../config/output_parser.js'
