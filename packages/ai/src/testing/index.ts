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
