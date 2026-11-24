import AIException from '../runtime/ai_exception.js'
import { classifyThrownEgressFailure } from '../egress/egress_outcome.js'
import type { AIErrorCode } from '../runtime/ai_exception.js'
import { AI_TOKENS_QUOTA } from '../config/constants.js'
import type VectorStoreService from './vector_store_service.js'
import type { VectorMatch } from './vector_store_service.js'
import { providerHealthCode } from '../egress/provider_circuit.js'
import type { ProviderAdmission } from '../egress/provider_circuit.js'
import { SOL_ERROR } from '@adonisjs-lasagna/sol/exceptions'
import type { ProviderCircuitKey, ProviderCircuitSeam } from '../egress/provider_circuit.js'
import {
  enforceCostGate,
  estimateEmbeddingTokens,
  holdCost,
  resolveCostSettings,
  type CostHold,
} from '../cost/cost_gate.js'
import { settleTokens } from '../cost/money.js'
import { providerKeyFingerprint, type AiRateLimitFingerprint } from '../cost/ai_rate_limiter.js'
import type { RetrievalLimit } from './retrieval_limit.js'
import type { AIEmbeddingProviderContract } from '../config/ai_embedding_contract.js'
import type { AiConfig, AIEmbeddingConfig, RetrievalScope } from '../config/define_config.js'
import type { MeteringRail, QuotaReservation } from '@adonisjs-lasagna/sol/metering'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * The narrow QuotaService surface a query embed needs: reserve/settle/
 * release. Unlike ingestion it needs no `getLimit`: a read writes no rows, so
 * it never touches the `embeddingCount` cap.
 */
export type RetrievalQuota = Pick<MeteringRail, 'reserve' | 'settle' | 'release'>

/** A validated retrieval request. Authorization (the scope) and body bounds are the controller's job. */
export interface RetrievalRequest {
  /** The natural-language query to embed and search for. */
  readonly query: string
  /** Per-request embedding model override (validated against the provider allow-list). */
  readonly model?: string | undefined
  /**
   * How many nearest matches to return.
   *
   * B2: a `RetrievalLimit` and not a `number`, and the docblock that used to say "already clamped
   * to `maxLimit` by the caller" is gone with the reason it was wrong: it was a docblock used as
   * the control on the exact field, while the clamp was written twice and neither copy covered
   * the fallback branch. The type is the claim now.
   */
  readonly limit: RetrievalLimit
  /** The per-user document ACL the retrievalFilter hook resolved. */
  readonly scope: RetrievalScope
}

/**
 * The two things an embed needs to happen: what to embed, and which model to ask for.
 *
 * Narrower than {@link RetrievalRequest} on purpose, because the metered ceremony
 * below reads exactly these two fields. Handing it a whole retrieval request meant
 * `embedQuery` had to invent a document scope it does not have and a limit of zero
 * that means nothing, and an invented value is the kind of thing a later reader
 * believes.
 */
export interface EmbedQueryRequest {
  /** The natural-language text to embed. */
  readonly query: string
  /** Per-request embedding model override (validated against the provider allow-list). */
  readonly model?: string | undefined
}

/** One embedded query: the vector, the model that produced it, and what it cost. */
export interface QueryEmbedding {
  readonly vector: readonly number[]
  /** The effective embedding model the provider reported, never the requested name. */
  readonly model: string
  /** Provider-reported tokens settled for this embed. */
  readonly tokens: number
}

/**
 * What a retrieval returned, with "no provider was dialed" as a MEMBER rather than as a value.
 *
 * R2 (D13-I2). A sources allow-list authorizing zero documents can never match a row, so
 * {@link RetrievalService.retrieve} short-circuits without spending an embed. The shipped shape
 * had `model: string` and `tokens: number` on one interface, so that arm had to invent both, and
 * what it invented was `model: request.model ?? ''`: the CLIENT'S asked-for name, written into a
 * column whose own docblock says "the effective embedding model the provider reported, never the
 * requested name", on an append-only row. The panel narrowed where that bites: on the chat RAG
 * path `request.model` is undefined, so the chat row recorded `''` rather than a client string,
 * and the client-typed-name reading holds only for `/ai/retrieve`. Both are the same defect, an
 * ACL that authorized nothing audited as a completed search.
 *
 * ## WHY A MEMBER AND NOT A NULLABLE FIELD
 *
 * The per-site fix is `model: ''`, which the panel's own impact lens calls the defensible minimum,
 * and it leaves `''` spanning "the client named no model" and "no provider ran". `string | null`
 * is barely better: it makes `model: request.model ?? null` the obvious next line. Deleting the
 * members is what forces the question, because every `.model` and `.tokens` read stops resolving
 * until it has narrowed, which is the rename effect reached by subtraction. The compiler then
 * enumerates both in-package readers.
 *
 * ## WHAT IS NOT CLOSED, AND THIS DOES NOT CLAIM IT IS
 *
 * The type does not force the narrowed branch to write the right value: inside
 * `if (!result.dialed)` a writer can still put `model: request.model ?? ''`. A brand forces a
 * shape and never a behaviour, and that applies to a union too. That half is held by
 * `security_retrieval_zero_source_row.spec.ts` and by nothing else, which is said here rather
 * than implied.
 */
export type RetrievalResult =
  | {
      /** No provider was dialed, so there is no model and no token count to report. */
      readonly dialed: false
      /** Always empty: a scope that sees nothing can match nothing. */
      readonly matches: readonly []
    }
  | {
      readonly dialed: true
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

  /**
   * The provider key fingerprint (or its name) for the per-key rate-limit bucket.
   *
   * P1 of `14-companion.md`, the same fold as its twin in `embedding_ingestion_service.ts`: one
   * producer rather than five copies of `?? provider.name`, and a branded answer, which is what
   * makes a bucket key unforgeable at the limiter. The brand is assignable to `string`, so
   * `circuitKey` below is unaffected.
   */
  get providerFingerprint(): AiRateLimitFingerprint {
    return providerKeyFingerprint(this.deps.provider)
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
    //
    // R2. It returns the `dialed: false` MEMBER, which has no `model` and no `tokens` to invent.
    // It used to return `model: request.model ?? ''`, the client's asked-for name in a column
    // documented as provider-reported, and the audit writers downstream could not tell that row
    // from a search that ran.
    if (request.scope.kind === 'sources' && request.scope.sources.length === 0) {
      return { dialed: false, matches: [] }
    }

    return this.#metered(tenant, request, signal, async (embedded) => {
      const vector = embedded.embeddings[0] ?? []
      const matches = await this.deps.store.search(
        tenant,
        { model: embedded.model, vector },
        { limit: request.limit, filter: request.scope }
      )
      this.deps.emitMetric(tenant.id, 'ai_retrieval_matches', matches.length)
      return { dialed: true, matches, model: embedded.model, tokens: embedded.tokens }
    })
  }

  /**
   * Embed one query under the full metered ceremony, and hand the vector back.
   *
   * The semantic cache's similarity tier needs a query vector and nothing else, and
   * this exists so it does not get one by growing a SECOND provider dial with its own
   * circuit, its own cost gate and its own pair of reservations to keep in step with
   * these. That is the same reasoning batches were built on: iteration and accounting
   * are worth adding, a second money machine is not. It also keeps the dial inside the
   * closed egress set I9 pins, so the cache module holds no `provider.embed(` at all.
   */
  async embedQuery(
    tenant: TenantModelContract,
    request: EmbedQueryRequest,
    signal: AbortSignal
  ): Promise<QueryEmbedding> {
    return this.#metered(tenant, request, signal, async (embedded) => ({
      vector: embedded.embeddings[0] ?? [],
      model: embedded.model,
      tokens: embedded.tokens,
    }))
  }

  /**
   * The metered embed, and the only place the ordering lives.
   *
   * Circuit, then currency, then tokens, then the dial, then settle, then release
   * whatever happened. `use` runs INSIDE the same try as the dial deliberately: that is
   * where the vector search used to sit, and moving it out would have changed which
   * failures are attributed to the read and which holds are released on which path, on
   * a money path, for the sake of a tidier extraction.
   */
  async #metered<T>(
    tenant: TenantModelContract,
    request: EmbedQueryRequest,
    signal: AbortSignal,
    use: (embedded: Awaited<ReturnType<AIEmbeddingProviderContract['embed']>>) => Promise<T>
  ): Promise<T> {
    // The health gate before the reservation, so a refused read holds no budget. It
    // throws `provider_circuit_open` (503, retryable, with a Retry-After).
    //
    // W3: what it HANDS BACK is what the observation is recorded on, and the two are fifty lines
    // apart, so the admission travels rather than being re-derived at the end.
    const admission = this.deps.circuit.admit(this.circuitKey, tenant.id)

    // Q3 ROUTES THIS SITE THOUGH IT IS NOT A FILED LOCATION, and the reason is the scan rather
    // than the defect: "no module reads `maxEmbeddingTokens` at a reserve site" is only decidable
    // with no exemptions, so one read left behind would make the rule worth nothing. The honest
    // figure here is the query's own length, which is what the currency side four lines down
    // estimates over, with the knob as a floor.
    const worstCase = Math.max(
      estimateEmbeddingTokens(request.query.length, resolveCostSettings(this.deps.aiConfig?.cost)),
      this.deps.config?.maxEmbeddingTokens ?? 0
    )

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
        signal,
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
        signal,
        admission
      )
      const used = await use(embedded)
      embeddedTokens = embedded.tokens
      await settleTokens(
        this.deps.quota,
        tenant.id,
        reservation,
        embedded.tokens,
        this.deps.emitMetric
      )
      this.deps.emitMetric(tenant.id, 'ai_retrieval_tokens_total', embedded.tokens)
      return used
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
    signal: AbortSignal,
    admission: ProviderAdmission
  ): Promise<Awaited<ReturnType<AIEmbeddingProviderContract['embed']>>> {
    const dialedAt = Date.now()
    try {
      const embedded = await this.deps.provider.embed(request, signal)
      this.deps.circuit.record(admission, { kind: 'success', ttfbMs: Date.now() - dialedAt })
      return embedded
    } catch (error) {
      // An untyped throw goes to the ONE classifier rather than to a literal, which is the
      // defect W2 found outside `providers/`: `provider_unavailable` was written here, in the
      // streaming spine and in `classifyProducerError`, so a `SafeFetchError` that arrived
      // untyped recorded an OUTAGE on the breaker even when it was an abort or a pin refusal.
      // The classifier answers `request_aborted` for the first and `byok_endpoint_blocked` for
      // the second, neither of which is a health code, so neither reaches the circuit.
      const code = providerHealthCode(
        error instanceof AIException ? error.aiCode : classifyThrownEgressFailure(error).code
      )
      if (code !== undefined) {
        this.deps.circuit.record(admission, {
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
  // `SOL_ERROR` AND NOT THE LITERALS THIS LINE USED TO SPELL. `check-error-codes.mjs` rule 3
  // refuses a code spelt where it is not declared, and `12-contracts.md`'s CTR-07 names THESE
  // LINES as the measurement it was written from. The kernel's `error_codes.ts` published only the
  // array and the type, so until the AI carry there was no name to import: for
  // `E_DEPENDENCY_UNAVAILABLE` there still was not one, because the class that declares it is
  // unpublished. That module now publishes the vocabulary by name, derived from the same array.
  if (code === SOL_ERROR.TENANT_QUOTA_EXCEEDED) return 'over_budget'
  return 'rate_limit_unavailable'
}
