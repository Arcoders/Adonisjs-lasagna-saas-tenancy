import AIException from '../exceptions/ai_exception.js'
import type { AIErrorCode } from '../exceptions/ai_exception.js'
import { AI_TOKENS_QUOTA, DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK } from '../constants.js'
import type VectorStoreService from './vector_store_service.js'
import type { VectorMatch } from './vector_store_service.js'
import { providerHealthCode } from './provider_circuit.js'
import type { ProviderCircuitKey, ProviderCircuitSeam } from './provider_circuit.js'
import { enforceCostGate, holdCost, type CostHold } from '../gateway/cost_gate.js'
import type { AIEmbeddingProviderContract } from '../types/ai_embedding_contract.js'
import type { AiConfig, AIEmbeddingConfig, RetrievalScope } from '../define_config.js'
import type { QuotaReservation } from '@adonisjs-lasagna/saas-tenancy/services'
import type { TenantModelContract } from '@adonisjs-lasagna/saas-tenancy/types'

/**
 * The narrow QuotaService surface a query embed needs: reserve/settle/
 * release. Unlike ingestion it needs no `getLimit`: a read writes no rows, so
 * it never touches the `embeddingCount` cap.
 */
export interface RetrievalQuota {
  reserve(tenant: TenantModelContract, quota: string, worstCase: number): Promise<QuotaReservation>
  settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<void>
  release(reservation: QuotaReservation): Promise<number>
}

/** A validated retrieval request. Authorization (the scope) and body bounds are the controller's job. */
export interface RetrievalRequest {
  /** The natural-language query to embed and search for. */
  readonly query: string
  /** Per-request embedding model override (validated against the provider allow-list). */
  readonly model?: string | undefined
  /** How many nearest matches to return (already clamped to `maxLimit` by the caller). */
  readonly limit: number
  /** The per-user document ACL the retrievalFilter hook resolved. */
  readonly scope: RetrievalScope
}

export interface RetrievalResult {
  readonly matches: VectorMatch[]
  /** The effective embedding model the provider reported (what the search filtered on). */
  readonly model: string
  /** Provider-reported tokens settled for the query embed. */
  readonly tokens: number
}

export interface RetrievalServiceDeps {
  store: VectorStoreService
  provider: AIEmbeddingProviderContract
  quota: RetrievalQuota
  /**
   * The provider-health circuit. Required, not optional: an embedding backend is an
   * egress like any other, and a query embed that keeps timing out should stop being
   * dialed for the same reason a chat completion should.
   */
  circuit: ProviderCircuitSeam
  /** Integer metric sink (MetricsService.emitMetric). */
  emitMetric: (tenantId: string, name: string, value: number) => void
  config: AIEmbeddingConfig | undefined
  /**
   * The full `ai` block, for the currency cost gate. Required (though its value may be
   * `undefined`) for the same reason the circuit is: an optional field would make "nobody
   * wired the config" indistinguishable from "the operator configured no cost governor",
   * and the first of those is a bug that would silently un-meter this egress.
   */
  aiConfig: AiConfig | undefined
}

/**
 * The retrieval (RAG read) orchestrator. It runs the same fail-closed
 * cost order as ingestion, minus the write: reserve the worst-case `aiTokens`
 * for a single query embed (a retrieval read still costs an embedding call, so
 * it is metered like a completion), embed the query, search the tenant's
 * vector store under the resolved document ACL scope, then settle the actual
 * tokens and always release the hold. The query is embedded with the SAME
 * provider the corpus was, and the search filters on the provider-reported
 * effective model, so a model naming drift can never silently return zero rows.
 * Authorization (the scope), request-shape validation and rate limiting are the
 * controller's responsibility; this service trusts a validated request.
 *
 * Stateful only through its injected seams, so it is a container singleton
 * (never `new`-ed per request).
 */
export default class RetrievalService {
  constructor(private readonly deps: RetrievalServiceDeps) {}

  /** The provider key fingerprint (or its name) for the per-key rate-limit bucket. */
  get providerFingerprint(): string {
    return this.deps.provider.keyFingerprint ?? this.deps.provider.name
  }

  /** Which health circuit this service's egress is admitted by and reports to. */
  get circuitKey(): ProviderCircuitKey {
    return { provider: this.deps.provider.name, keyFingerprint: this.providerFingerprint }
  }

  async retrieve(
    tenant: TenantModelContract,
    request: RetrievalRequest,
    signal: AbortSignal
  ): Promise<RetrievalResult> {
    // A sources allow-list authorizing zero documents can never match a row, so
    // return without spending an embed (a scope that sees nothing costs nothing).
    if (request.scope.kind === 'sources' && request.scope.sources.length === 0) {
      return { matches: [], model: request.model ?? '', tokens: 0 }
    }

    // The health gate before the reservation, so a refused read holds no budget. It
    // throws `provider_circuit_open` (503, retryable, with a Retry-After).
    this.deps.circuit.admit(this.circuitKey, tenant.id)

    const worstCase = this.deps.config?.maxEmbeddingTokens ?? DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK

    // A query embed is priced egress like any other: the currency gate runs before both
    // reservations, so an unpriced embedding model is refused 402 having held nothing.
    const plan = await enforceCostGate(
      {
        tenant,
        provider: this.deps.provider.name,
        model: request.model ?? this.deps.config?.defaultModel ?? '',
        promptChars: request.query.length,
        // An embedding has no output side at all, so the whole estimate is the input.
        maxOutputTokens: 0,
      },
      this.deps.aiConfig
    )

    // Money first, tokens second, and the money comes back if the tokens refuse. Same
    // ordering and same reasoning as the streaming spine's `#preflight`.
    let cost: CostHold | null
    try {
      cost = await holdCost(this.deps.quota, tenant, plan, this.deps.emitMetric)
    } catch (error) {
      throw new AIException(
        classifyReserveError(error),
        'the ai cost governor rejected the currency reservation',
        { cause: error }
      )
    }

    let reservation: QuotaReservation
    try {
      reservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, worstCase)
    } catch (error) {
      // Fail-closed by construction: a quota-backend outage is a 503, not a free read.
      await cost?.release()
      throw new AIException(
        classifyReserveError(error),
        'the ai cost governor rejected the reservation',
        { cause: error }
      )
    }

    let embeddedTokens = 0
    try {
      const embedded = await this.#embedObserved(
        { input: [request.query], model: request.model },
        signal
      )
      const vector = embedded.embeddings[0] ?? []
      const matches = await this.deps.store.search(
        tenant,
        { model: embedded.model, vector },
        { limit: request.limit, filter: request.scope }
      )
      embeddedTokens = embedded.tokens
      await this.deps.quota.settle(reservation, embedded.tokens)
      this.deps.emitMetric(tenant.id, 'ai_retrieval_tokens_total', embedded.tokens)
      this.deps.emitMetric(tenant.id, 'ai_retrieval_matches', matches.length)
      return { matches, model: embedded.model, tokens: embedded.tokens }
    } catch (error) {
      this.deps.emitMetric(tenant.id, 'ai_retrieval_errors', 1)
      throw error
    } finally {
      // Always return the unused holds, whatever happened after the reserve. The currency
      // hold settles from the provider's REPORTED input tokens rather than from the
      // estimate: a real number beats a conservative guess the moment one exists, and on a
      // path that never reached the provider it is zero, which is exactly right.
      await this.deps.quota.release(reservation).catch(() => {})
      await cost?.settleAndRelease(embeddedTokens)
    }
  }

  /**
   * The one embedding dial, wrapped so the circuit hears exactly one outcome for it.
   *
   * It is deliberately narrower than the caller's try/catch: a vector-store failure or a
   * settle blip happens AFTER the provider answered, and blaming the embedding backend
   * for the database being slow would open a circuit on a provider that is perfectly
   * healthy. Only what this call itself throws counts.
   */
  async #embedObserved(
    request: { input: string[]; model?: string | undefined },
    signal: AbortSignal
  ): Promise<Awaited<ReturnType<AIEmbeddingProviderContract['embed']>>> {
    const dialedAt = Date.now()
    try {
      const embedded = await this.deps.provider.embed(request, signal)
      this.deps.circuit.record(this.circuitKey, { kind: 'success', ttfbMs: Date.now() - dialedAt })
      return embedded
    } catch (error) {
      // An untyped throw is the transport dying, so it maps to an outage the same way
      // the streaming spine maps one. A config-shaped refusal records nothing.
      const code = providerHealthCode(
        error instanceof AIException ? error.aiCode : 'provider_unavailable'
      )
      if (code !== undefined) {
        this.deps.circuit.record(this.circuitKey, {
          kind: 'failure',
          ttfbMs: Date.now() - dialedAt,
          code,
        })
      }
      throw error
    }
  }
}

/** Map a reserve failure to a code, mirroring the ingestion path: quota exceeded -> 402, else fail-closed 503. */
function classifyReserveError(error: unknown): AIErrorCode {
  const code = (error as { code?: string } | null)?.code
  if (code === 'E_TENANT_QUOTA_EXCEEDED') return 'over_budget'
  return 'rate_limit_unavailable'
}
