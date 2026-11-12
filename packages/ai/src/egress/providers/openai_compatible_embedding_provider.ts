import { createHash } from 'node:crypto'
import { readBounded, SafeFetchError } from '@adonisjs-lasagna/sol/egress'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'
import { AI_CONTRACT_VERSION } from '../../runtime/contract_version.js'
import AIException from '../../runtime/ai_exception.js'
import { assertModelAllowed } from './model_allowlist.js'
import { defaultAiProviderDeps, type AIProviderDeps } from './base_provider.js'
import { parseOpenAiEmbeddings } from '../wire/openai_embeddings.js'
import { OPENAI_EMBEDDINGS_PATH } from './provider_constants.js'
import {
  AI_EMBEDDING_JSON_BYTES_PER_FLOAT,
  AI_EMBEDDING_RESPONSE_ENVELOPE_BYTES,
  MAX_EMBEDDING_DIM,
} from '../../config/constants.js'

/**
 * The most bytes an embeddings answer for `vectors` inputs can honestly be.
 *
 * THE SITE EGR-01 IS NAMED AFTER IS THE ONE BELOW, and `FIXORDER.md` puts it in those words: the
 * buffered path concatenates without a cap, so an AI-side ceiling on the streaming path "leaves
 * OpenAICompatibleEmbeddingProvider.embed OOMing on a 2 GB 200 while the wire-budget specs read
 * green".
 *
 * It is DERIVED per call rather than named as a constant, because the answer's size is known from
 * the request: one vector per input, each at most `MAX_EMBEDDING_DIM` components, each component
 * serialising to at most `AI_EMBEDDING_JSON_BYTES_PER_FLOAT` with `encoding_format: 'float'`. A
 * batch of one gets a tight bound and a batch of sixty-four a proportionate one, which a single
 * constant could not do for both.
 *
 * It is declared here, once, because EGR-01 asks for two layers over ONE number: the dial and the
 * read both call it, so a bound somebody tightens is tightened in both places or in neither.
 */
function embeddingsResponseCeiling(vectors: number): number {
  return (
    AI_EMBEDDING_RESPONSE_ENVELOPE_BYTES +
    vectors * MAX_EMBEDDING_DIM * AI_EMBEDDING_JSON_BYTES_PER_FLOAT
  )
}
import type { AIProviderConfig, AIProviderName } from '../../config/define_config.js'
import type {
  AIEmbeddingCapabilities,
  AIEmbeddingProviderContract,
  AIEmbeddingRequest,
  AIEmbeddingResult,
} from '../../config/ai_embedding_contract.js'

/** The built-in identity of an OpenAI-compatible embedding provider. */
export interface OpenAiEmbeddingParams {
  name: AIProviderName
  /** The default public endpoint; overridden by `config.baseUrl` (BYOK / self-host). */
  baseUrl: string
  /** The default model when neither the request nor config sets one. */
  defaultModel?: string | undefined
}

/**
 * A provider for any OpenAI-compatible `/embeddings` endpoint (OpenAI, Voyage,
 * Jina, Cohere-compatible, and self-hosted). One adapter serves them all because
 * they share the wire format; only the name, base URL and model differ. It is
 * non-streaming (embeddings return in one JSON body) and posts through the
 * kernel's `safeFetch`. A `baseUrl` is always IP-pinned; declaring its origin in
 * `config.ai.selfHosted.origins` inverts which addresses the pin accepts rather
 * than switching it off, so an undeclared private endpoint and a declared public
 * one are both refused as `byok_endpoint_blocked`. No vendor SDK, nothing
 * hardcoded, the key is read from config and never logged or placed in an error.
 */
export default class OpenAICompatibleEmbeddingProvider implements AIEmbeddingProviderContract {
  readonly name: AIProviderName
  readonly contractVersion = AI_CONTRACT_VERSION
  readonly capabilities: AIEmbeddingCapabilities = { embedding: true }

  readonly #baseUrl: string
  readonly #defaultModel?: string | undefined
  #keyFingerprint?: string

  constructor(
    params: OpenAiEmbeddingParams,
    protected readonly cfg: AIProviderConfig,
    protected readonly deps: AIProviderDeps = defaultAiProviderDeps
  ) {
    this.name = params.name
    this.#baseUrl = cfg.baseUrl ?? params.baseUrl
    this.#defaultModel = cfg.defaultModel ?? params.defaultModel
  }

  /** A one-way SHA-256 fingerprint of the configured key, never the key itself. */
  get keyFingerprint(): string {
    if (this.#keyFingerprint === undefined) {
      this.#keyFingerprint = createHash('sha256').update(this.cfg.apiKey).digest('hex')
    }
    return this.#keyFingerprint
  }

  async verifyConfig(): Promise<void> {
    if (typeof this.cfg.apiKey !== 'string' || this.cfg.apiKey.length === 0) {
      throw new AIException('config_missing', `${this.name} embedding api key is not configured`)
    }
  }

  async embed(request: AIEmbeddingRequest, signal: AbortSignal): Promise<AIEmbeddingResult> {
    const model = this.#resolveModel(request)
    const res = await this.#post(model, request.input, signal)
    if (res.status < 200 || res.status >= 300) {
      throw new AIException(
        res.status === 429 ? 'rate_limited' : 'provider_unavailable',
        `${this.name} embeddings returned HTTP ${res.status}`
      )
    }
    // EGR-01'S SECOND LAYER, AND THIS LINE WAS ITS ONE VIOLATION IN THE WORKSPACE. It read
    // `await res.json()`, which buffers the whole body and takes no ceiling from the caller, so
    // the bound it ran under was whatever the dial happened to pass. `readBounded` takes the
    // number, which is the same derivation `#post` dialled with, so the two layers cannot
    // disagree and the parse never sees more bytes than the request could have answered with.
    const bounded = await readBounded(res, embeddingsResponseCeiling(request.input.length))
    return parseOpenAiEmbeddings(JSON.parse(bounded), model)
  }

  /** The request model, defaulted from config then the built-in, checked against the allow-list. */
  #resolveModel(request: AIEmbeddingRequest): string {
    const model = request.model ?? this.#defaultModel
    if (typeof model !== 'string' || model.length === 0) {
      throw new AIException('invalid_request', `${this.name} embeddings require a model`)
    }
    assertModelAllowed(this.name, model, this.cfg.allowedModels, 'embed')
    return model
  }

  async #post(model: string, input: readonly string[], signal: AbortSignal): Promise<Response> {
    try {
      return await this.deps.fetch(`${this.#baseUrl}${OPENAI_EMBEDDINGS_PATH}`, {
        maxBytes: embeddingsResponseCeiling(input.length),
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'authorization': `Bearer ${this.cfg.apiKey}`,
        },
        // encoding_format:'float' forces number-array vectors, never base64.
        body: JSON.stringify({ model, input, encoding_format: 'float' }),
        signal,
        // Same rule as the chat side: present only when the operator declared
        // origins, so a deployment dialing a public vendor is on the pinned path
        // it has always been on.
        ...(this.deps.allowedOrigins ? { allowedOrigins: this.deps.allowedOrigins } : {}),
      })
    } catch (error) {
      // The same five-way split as the chat side, and for the same reason: this
      // egress is admitted by the SAME provider circuit, so mislabelling a failure
      // here opens a breaker shared by every tenant on one operator key. Telling
      // refusal from outage was only half of it — a rejected TLS handshake and a
      // caller hang-up are un-retryable too, and folding them into the outage arm
      // put a healthy provider's circuit at the mercy of a bad certificate or a
      // cancelled request. See base_provider.post; these two must not diverge.
      if (error instanceof SafeFetchError) {
        switch (error.kind) {
          case 'refused':
            throw new AIException(
              'byok_endpoint_blocked',
              `${this.name} embedding endpoint blocked`,
              { cause: error }
            )
          case 'tls':
            throw new AIException(
              'byok_endpoint_untrusted',
              `${this.name} embedding endpoint certificate was not trusted`,
              { cause: error }
            )
          case 'aborted':
            throw new AIException('request_aborted', `${this.name} embedding request was aborted`, {
              cause: error,
            })
          case 'transient':
            throw new AIException(
              'provider_unavailable',
              `${this.name} embedding endpoint unreachable`,
              { cause: error }
            )
          // The fifth kind, and the one the "same four-way split" comment above was
          // already wrong about. An oversized embeddings response is the sharpest case
          // of the pair: a silently short body is a silently wrong VECTOR, which no
          // caller downstream can detect, so the transport refuses and this names the
          // refusal instead of rethrowing a foreign class at the gateway.
          case 'too-large':
            throw new AIException(
              'provider_wire_overflow',
              `${this.name} embedding response exceeded its byte ceiling`,
              { cause: error }
            )
          default:
            return assertNever(error.kind, 'safeFetch failure kind')
        }
      }
      throw error
    }
  }
}
