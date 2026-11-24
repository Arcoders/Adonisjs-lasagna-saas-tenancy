import { createHash } from 'node:crypto'
import { SOL_ERROR } from '@adonisjs-lasagna/sol/exceptions'
import { isPinRefusal, SafeFetchError, type SafeFetchOptions } from '@adonisjs-lasagna/sol/egress'
import AIException from '../runtime/ai_exception.js'
import type { AIErrorCode } from '../runtime/ai_exception.js'
import {
  AI_TOKENS_QUOTA,
  DEFAULT_INGESTION_MAX_BYTES,
  DEFAULT_INGESTION_TIMEOUT_MS,
  EMBEDDING_COUNT_QUOTA,
} from '../config/constants.js'
import type VectorStoreService from './vector_store_service.js'
import { providerHealthCode } from '../egress/provider_circuit.js'
import type { ProviderAdmission } from '../egress/provider_circuit.js'
import { classifyThrownEgressFailure } from '../egress/egress_outcome.js'
import { settleTokens } from '../cost/money.js'
import { estimateEmbeddingTokens, resolveCostSettings } from '../cost/cost_gate.js'
import { providerKeyFingerprint, type AiRateLimitFingerprint } from '../cost/ai_rate_limiter.js'
import type { ProviderCircuitKey, ProviderCircuitSeam } from '../egress/provider_circuit.js'
import {
  enforceCostGate,
  holdCost,
  reserveCostPlan,
  nextCallHold,
  resumeCostHold,
  type CostHold,
} from '../cost/cost_gate.js'
import type { AIEmbeddingProviderContract } from '../config/ai_embedding_contract.js'
import type { AiConfig, AIEmbeddingConfig } from '../config/define_config.js'
import type { MeteringRail, QuotaReservation } from '@adonisjs-lasagna/sol/metering'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/** The narrow QuotaService surface the non-streaming embed path needs. */
export type IngestionQuota = Pick<MeteringRail, 'reserve' | 'settle' | 'release' | 'getLimit'>

/** A validated ingest request. Content bounds + authorization are the controller's job. */
export interface IngestionRequest {
  /** The document / batch key: provenance root and the rollback-by-source unit. */
  readonly source: string
  /** Pre-chunked inline texts to embed (chunking a large doc is the host's job in 1.0). */
  readonly input: readonly string[]
  /** Optional remote document, fetched through the SSRF-pinned fetch and appended as one chunk. */
  readonly sourceUrl?: string | undefined
  /** Non-PII metadata stored per row. */
  readonly metadata: Record<string, unknown>
  /** Per-request model override (validated against the provider allow-list). */
  readonly model?: string | undefined
  /** The SHA-256 of the authenticated principal (provenance `actor`), never the raw id. */
  readonly actorHash: string | null
}

/** What the submit half needs to price and admit an offloaded ingest. */
export interface OffloadReserveRequest {
  readonly model?: string | undefined
}

/**
 * The holds a submitted ingest carries into its job. Plain data on purpose: a
 * `QuotaReservation` is serializable and a `CostHold` (which closes over a price)
 * is not, so this is the shape that can survive the queue.
 */
export interface OffloadHolds {
  readonly tokenReservation: QuotaReservation
  readonly costReservation: QuotaReservation | null
}

/** What the job half needs once its payload has been parsed. */
export interface OffloadRunRequest {
  readonly source: string
  readonly sourceUrl: string
  readonly metadata: Record<string, unknown>
  readonly model?: string | undefined
  readonly actorHash: string | null
}

export interface IngestionResult {
  readonly ids: string[]
  /** Chunks embedded this request. */
  readonly count: number
  /** Rows newly stored (excludes idempotent dedup hits). */
  readonly inserted: number
  readonly model: string
  readonly dimension: number
  /** Provider-reported tokens settled (for the audit trail). */
  readonly tokens: number
}

export interface EmbeddingIngestionDeps {
  store: VectorStoreService
  provider: AIEmbeddingProviderContract
  quota: IngestionQuota
  /**
   * The provider-health circuit. Required, not optional: an embedding backend is an
   * egress like any other, and a batch ingest that keeps failing should stop being
   * dialed for the same reason a chat completion should.
   */
  circuit: ProviderCircuitSeam
  /** The kernel IP-pinned fetch (safeFetch), for the optional document fetch. */
  fetch: (url: string, opts: SafeFetchOptions) => Promise<Response>
  /** Integer metric sink (MetricsService.emitMetric). */
  emitMetric: (tenantId: string, name: string, value: number) => void
  config: AIEmbeddingConfig | undefined
  /**
   * The full `ai` block, for the currency cost gate. Required (though its value may be
   * `undefined`), like the circuit beside it: an optional field would make "nobody wired
   * the config" read the same as "the operator configured no cost governor", and the first
   * of those is a bug that would silently un-meter this egress.
   */
  aiConfig: AiConfig | undefined
}

/**
 * The embedding-ingestion orchestrator. It runs the fail-closed cost
 * order: resolve the texts (inline + an optional SSRF-pinned document fetch),
 * reserve the worst-case `aiTokens` (a non-streaming call still costs money, so
 * it is metered like a completion), embed, store idempotently under the
 * embeddingCount cap, then settle the actual tokens and always release the hold.
 * Authorization, request-shape validation and idempotency are the controller's
 * responsibility; this service trusts a validated request and owns the
 * reserve/embed/store/settle machine.
 */
export default class EmbeddingIngestionService {
  constructor(private readonly deps: EmbeddingIngestionDeps) {}

  /**
   * The provider key fingerprint (or its name) for the per-key rate-limit bucket.
   *
   * P1 of `14-companion.md`: the `?? provider.name` fold lived in five places, three inline at
   * `.check(` call sites and twice in a getter like this one, so the convention was a habit rather
   * than a function. It is `providerKeyFingerprint` now, and the answer is branded, which is what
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

  async ingest(
    tenant: TenantModelContract,
    request: IngestionRequest,
    signal: AbortSignal
  ): Promise<IngestionResult> {
    // The health gate first, before the document fetch and before the reservation, so a
    // refused ingest neither downloads anything nor holds budget. It throws
    // `provider_circuit_open` (503, retryable, with a Retry-After).
    //
    // W3: the admission it hands back is what the observation is recorded on, and it travels
    // into `#embedStoreSettle` rather than being re-derived at the dial.
    const admission = this.deps.circuit.admit(this.circuitKey, tenant.id)

    const texts = [...request.input]
    if (request.sourceUrl) texts.push(await this.#fetchDocument(request.sourceUrl, signal))
    if (texts.length === 0) {
      throw new AIException('invalid_request', 'an ingest needs a non-empty input or a sourceUrl')
    }

    // Q3: THE SAME BOUND AND THE SAME DIVISOR AS THE CURRENCY SIDE, which reads `promptChars`
    // four lines below from this very sum. It was `texts.length * maxEmbeddingTokens`, so a
    // `sourceUrl` document arriving as ONE text reserved one chunk's worth of tokens whatever
    // its size, and `maxEmbeddingTokens` was a free-standing 512 that no bound and no divisor
    // produced. The knob is still the host's say in the matter and it is now a FLOOR the boot
    // relation holds above the derivation, rather than the figure itself.
    const promptChars = texts.reduce((total, text) => total + text.length, 0)
    const worstCase = Math.max(
      estimateEmbeddingTokens(promptChars, resolveCostSettings(this.deps.aiConfig?.cost)),
      this.deps.config?.maxEmbeddingTokens ?? 0
    )

    // Priced egress, so the currency gate runs before both reservations. The estimate is
    // over the RESOLVED texts, which is why it sits after the document fetch: a `sourceUrl`
    // ingest's real input size is not knowable before the document is in hand.
    const plan = await enforceCostGate(
      {
        tenant,
        provider: this.deps.provider.name,
        model: request.model ?? this.deps.config?.defaultModel ?? '',
        promptChars,
        // An embedding produces a vector, not tokens: the whole estimate is the input side.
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
      // Fail-closed by construction: a quota-backend outage is a 503, not a free pass.
      await cost?.release()
      throw new AIException(
        classifyReserveError(error),
        'the ai cost governor rejected the reservation',
        {
          cause: error,
        }
      )
    }

    let embeddedTokens = 0
    try {
      return await this.#embedStoreSettle(
        tenant,
        admission,
        texts,
        {
          metadata: request.metadata,
          model: request.model,
          actorHash: request.actorHash,
          source: request.source,
        },
        reservation,
        signal,
        (tokens) => {
          embeddedTokens = tokens
        }
      )
    } catch (error) {
      this.deps.emitMetric(tenant.id, 'ai_embedding_errors', 1)
      throw error
    } finally {
      // Always return the unused holds, whatever happened after the reserve. The currency
      // hold settles from the provider's REPORTED tokens rather than from the estimate: a
      // real number beats a conservative guess the moment one exists, and on a path that
      // never reached the provider it is zero, which is exactly right.
      await this.deps.quota.release(reservation).catch(() => {})
      await cost?.settleAndRelease(embeddedTokens)
    }
  }

  /**
   * The SUBMIT half of the async offload: admit, price, and place both holds,
   * without fetching or embedding anything.
   *
   * Reserving here rather than in the job is the whole point. A job that checked
   * its budget only when it ran could be queued a thousand times inside a budget
   * that allows ten, and every one of them would pass its own check on the way
   * out of the queue. Reserving at submit means the 402 arrives before the 202
   * does, which is the only order in which the promise the 202 makes is true.
   *
   * The currency estimate is over `ingestionMaxBytes`, not over the document,
   * because the document is not in hand yet and will not be until the job runs.
   * That is the conservative direction and the only safe one: the hold is a
   * ceiling the worker settles DOWN from, and an under-estimate would silently
   * stop recording spend past the hold. A tenant is therefore gated on what the
   * fetch is ALLOWED to cost, which is the honest reading of admitting work whose
   * size nobody knows yet.
   */
  async reserveForOffload(
    tenant: TenantModelContract,
    request: OffloadReserveRequest,
    signal: AbortSignal
  ): Promise<OffloadHolds> {
    // Same order as `ingest`: the health gate first, so a refused submit holds
    // nothing and queues nothing. Its admission is DISCARDED here on purpose: this path
    // queues a job and dials nothing, so it records no outcome and holds no probe.
    void this.deps.circuit.admit(this.circuitKey, tenant.id)

    // Q3: ONE name for the bound both halves of this reservation read. A submit has no document
    // yet, so what it is subject to is the byte ceiling, and writing it twice is how the currency
    // side came to price a megabyte while the token side reserved 512 tokens for it.
    const submitChars = this.deps.config?.ingestionMaxBytes ?? DEFAULT_INGESTION_MAX_BYTES

    const plan = await enforceCostGate(
      {
        tenant,
        provider: this.deps.provider.name,
        model: request.model ?? this.deps.config?.defaultModel ?? '',
        promptChars: submitChars,
        maxOutputTokens: 0,
        // Q6: threaded from the controller, which is the submit's own request. A submit that the
        // client abandoned should not still be waiting on a price book, and the deadline bounds it
        // either way.
        signal,
      },
      this.deps.aiConfig
    )

    // Q2: through the package's one currency mint, which carries the precondition this site did
    // not. It was the confirmed critical, and the mechanism of it is worth the comment: core
    // demands `Math.floor(worstCase) > 0` and refuses with an UNTYPED `Error`, so a host pricing a
    // model at nothing had every async ingest to it answer `rate_limit_unavailable`, a retryable
    // 503 for ever, naming the rate limiter while the cause sat in the price book. `holdCost` and
    // the streaming spine each restated the precondition in their own words; this one did not, and
    // the invariant is not that the test is here, it is that there is no second place it could be
    // missing from.
    let costReservation: QuotaReservation | null = null
    try {
      // X8. Round 1: the offload reserves once, in the request, for the one embedding call the
      // worker will make. It is named in `nextCallHold`'s own docblock as a FUTURE consumer of
      // per-round holds rather than one served today, because it reserves in one process and
      // settles in another and that has not been measured against this.
      //
      // The `plan === null` arm is here rather than left to the mint for the reason `holdCost`
      // states where it does the same: a hold is minted FROM a plan, and the alternative was a
      // zero sentinel, which would be a second producer of a brand whose whole mechanism is
      // having one. The ZERO-hold precondition this comment is about stays in the mint.
      const placed =
        plan === null
          ? null
          : await reserveCostPlan(this.deps.quota, tenant, plan, nextCallHold(plan, 1))
      costReservation = placed === null ? null : placed.reservation
    } catch (error) {
      throw new AIException(
        classifyReserveError(error),
        'the ai cost governor rejected the currency reservation',
        { cause: error }
      )
    }

    // Q3: the document is not in hand at a submit, so the character bound the request is
    // subject to IS `ingestionMaxBytes` -- which is the very number the currency side of this
    // function passes as `promptChars` twenty lines above. That asymmetry was the defect: one
    // half of one reservation priced a megabyte and the other reserved 512 tokens for it. The
    // old comment here called the per-chunk figure "exact rather than a bound", which was true
    // of a chunk and false of this path, where the drained document is the chunk.
    const tokenCeiling = Math.max(
      estimateEmbeddingTokens(submitChars, resolveCostSettings(this.deps.aiConfig?.cost)),
      this.deps.config?.maxEmbeddingTokens ?? 0
    )
    let tokenReservation: QuotaReservation
    try {
      tokenReservation = await this.deps.quota.reserve(tenant, AI_TOKENS_QUOTA, tokenCeiling)
    } catch (error) {
      // Money first, tokens second, and the money comes back if the tokens refuse.
      if (costReservation) await this.deps.quota.release(costReservation).catch(() => {})
      throw new AIException(
        classifyReserveError(error),
        'the ai cost governor rejected the reservation',
        { cause: error }
      )
    }

    return { tokenReservation, costReservation }
  }

  /**
   * Give back holds placed by {@link reserveForOffload} for a submit that never
   * became a queued job. Best-effort by construction: the `QuotaReservation` TTL
   * is the real backstop, so a failure here costs a hold for the TTL and never
   * the error the caller is already handling.
   */
  async releaseOffloadHolds(holds: OffloadHolds): Promise<void> {
    await this.deps.quota.release(holds.tokenReservation).catch(() => {})
    if (holds.costReservation) {
      await this.deps.quota.release(holds.costReservation).catch(() => {})
    }
  }

  /**
   * The JOB half: fetch the document, embed it, store it, and settle the holds
   * the request placed.
   *
   * The document is re-fetched here through the same IP-pinned fetch the inline
   * path uses, with the pin evaluated NOW. That is not an implementation detail
   * to tidy away later: carrying a submit-time address forward would defeat the
   * SSRF guard exactly the way DNS rebinding is supposed to, since a name that
   * resolved public when the request arrived can resolve to link-local by the
   * time the worker picks the job up.
   *
   * The currency gate runs a second time, over the document that actually
   * arrived. The re-estimate is always at or under the submit-time bound (the
   * document cannot be larger than the byte cap the fetch enforces), so the
   * second gate never refuses on SIZE; what it catches is a price that moved
   * while the job was queued, since the price book is host code and a job can sit
   * for a while. A refusal fails the job with the holds released rather than
   * embedding something nobody agreed to pay for.
   */
  async runOffloaded(
    tenant: TenantModelContract,
    request: OffloadRunRequest,
    holds: OffloadHolds,
    signal: AbortSignal
  ): Promise<IngestionResult> {
    // Every exit from here on releases, which is why the health gate, the fetch and
    // the second cost gate are all INSIDE the try. They are the paths most likely to
    // throw, and a throw before the `finally` was armed would sit on both holds for
    // the whole reservation TTL. The TTL is the backstop for a worker that died, not
    // for one that took a normal error branch.
    let embeddedTokens = 0
    let cost: CostHold | null = null
    try {
      const admission = this.deps.circuit.admit(this.circuitKey, tenant.id)

      const text = await this.#fetchDocument(request.sourceUrl, signal)
      const plan = await enforceCostGate(
        {
          tenant,
          provider: this.deps.provider.name,
          model: request.model ?? this.deps.config?.defaultModel ?? '',
          promptChars: text.length,
          signal,
          maxOutputTokens: 0,
        },
        this.deps.aiConfig
      )
      cost =
        plan === null || holds.costReservation === null
          ? null
          : resumeCostHold(
              this.deps.quota,
              tenant,
              plan,
              holds.costReservation,
              this.deps.emitMetric
            )

      return await this.#embedStoreSettle(
        tenant,
        admission,
        [text],
        {
          metadata: request.metadata,
          model: request.model,
          actorHash: request.actorHash,
          source: request.source,
        },
        holds.tokenReservation,
        signal,
        (tokens) => {
          embeddedTokens = tokens
        }
      )
    } catch (error) {
      this.deps.emitMetric(tenant.id, 'ai_embedding_errors', 1)
      throw error
    } finally {
      await this.deps.quota.release(holds.tokenReservation).catch(() => {})
      // Same idiom as the inline path: settle whatever hold this run re-attached.
      await cost?.settleAndRelease(embeddedTokens)
      // A submit-time currency hold this run never re-attached to a plan is still
      // open. It happens when the governor was configured at submit and is not now,
      // or when the run refused before the second gate resolved a price. Give it back
      // rather than leaving it to the reservation TTL.
      if (cost === null && holds.costReservation !== null) {
        await this.deps.quota.release(holds.costReservation).catch(() => {})
      }
    }
  }

  /**
   * Embed the resolved texts, store them, and settle the token reservation. The
   * tail both the inline and the offloaded path share, so the dedup identity, the
   * `embeddingCount` cap and the settle order cannot drift between them.
   */
  async #embedStoreSettle(
    tenant: TenantModelContract,
    admission: ProviderAdmission,
    texts: string[],
    request: {
      metadata: Record<string, unknown>
      model?: string | undefined
      actorHash: string | null
      source: string
    },
    reservation: QuotaReservation,
    signal: AbortSignal,
    reportTokens: (tokens: number) => void
  ): Promise<IngestionResult> {
    const result = await this.#embedObserved(
      { input: texts, model: request.model },
      signal,
      admission
    )
    const chunks = texts.map((content, i) => ({
      content,
      // The dedup identity folds the model in (not just the content), so a
      // re-ingest of the same content under a DIFFERENT same-dimension model is
      // a fresh row, not a swallowed `ON CONFLICT DO NOTHING` no-op that would
      // leave retrieval under the new model empty. A re-ingest under the SAME
      // model stays idempotent.
      contentHash: dedupHash(result.model, content),
      metadata: request.metadata,
      model: result.model,
      actor: request.actorHash,
      embedding: result.embeddings[i] ?? [],
    }))

    // MTR-06 AT THE ONE SITE IN THIS PACKAGE THAT READS A CEILING, and the refusal below is a
    // behaviour change with a cost worth stating. A host that declared a `plans` block and never
    // named `embeddingCount` used to get `Infinity` here, which is an uncapped store bought by a
    // name nobody wrote, and a host that misspelled the name got the same thing with no way to
    // find out. It now refuses, and a host that genuinely wants no ceiling says so by declaring
    // the name with a non-finite value, which answers `unlimited` rather than `unknown-quota`.
    const limit = await this.deps.quota.getLimit(tenant, EMBEDDING_COUNT_QUOTA)
    if (limit.kind === 'unknown-quota') {
      throw new AIException(
        'config_missing',
        `no plan declares the "${EMBEDDING_COUNT_QUOTA}" quota, so this host has no ceiling for ` +
          `stored embeddings. Declare it in config.plans, with a non-finite value for no limit.`
      )
    }
    const stored = await this.deps.store.insert(tenant, request.source, chunks, {
      maxCount: limit.kind === 'limited' ? limit.value : Number.POSITIVE_INFINITY,
    })

    reportTokens(result.tokens)
    // Through the token settle choke (Q9), which reads the engine's own `clampedBy` and counts
    // a clamp. It propagates what the rail throws, so this site's posture does not move.
    await settleTokens(this.deps.quota, tenant.id, reservation, result.tokens, this.deps.emitMetric)
    this.deps.emitMetric(tenant.id, 'ai_embeddings_ingested', stored.inserted)
    this.deps.emitMetric(tenant.id, 'ai_embedding_tokens_total', result.tokens)

    return {
      ids: stored.ids,
      count: texts.length,
      inserted: stored.inserted,
      model: result.model,
      dimension: result.dimension,
      tokens: result.tokens,
    }
  }

  /**
   * The one embedding dial, wrapped so the circuit hears exactly one outcome for it.
   *
   * It is deliberately narrower than the caller's try/catch: the vector-store write, the
   * quota settle and the `embeddingCount` cap all happen AFTER the provider answered, and
   * blaming the embedding backend for a full disk would open a circuit on a provider that
   * is perfectly healthy. Only what this call itself throws counts.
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
      // W2 RESIDUE, FOUND WHILE THREADING W3. This was the fourth copy of the literal that
      // commit removed from three places: an untyped `SafeFetchError` recorded an OUTAGE here
      // even when it was an abort or a pin refusal. The classifier answers `request_aborted`
      // and `byok_endpoint_blocked`, neither of which is a health code, so neither reaches the
      // circuit. A config-shaped refusal still records nothing.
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

  /**
   * Fetch a document through the kernel SSRF-pinned fetch. A private /
   * metadata / loopback URL is refused by the pin (SafeFetchError) and surfaced
   * as `doc_fetch_blocked`; the kernel guard is the enforcer, so this site is on
   * the no-silent allowlist rather than emitting a duplicate satellite guard.
   *
   * The body is STREAMED (`streaming: true`) and drained under a running byte cap
   * so the transfer is aborted the instant it crosses `ingestionMaxBytes`; it is
   * never buffered whole first, so a hostile public host (one that passes the
   * IP-pin) cannot OOM the worker with a multi-GB
   * body. A separate `ingestionTimeoutMs` bounds a slow / hung upstream.
   */
  async #fetchDocument(url: string, signal: AbortSignal): Promise<string> {
    const timeoutMs = this.deps.config?.ingestionTimeoutMs ?? DEFAULT_INGESTION_TIMEOUT_MS
    // ONE NUMBER FOR BOTH LAYERS, resolved before the call. `#drainBounded` below already enforces
    // this bound as the body is consumed, and on a STREAMING response that was genuinely a memory
    // ceiling rather than a post-mortem, because nothing accumulates before it. What passing it to
    // the transport buys is that the two layers cannot disagree: a ceiling the caller enforces and
    // a transport that would have accepted more is a bound somebody can move in one place.
    const maxBytes = this.deps.config?.ingestionMaxBytes ?? DEFAULT_INGESTION_MAX_BYTES
    let response: Response
    try {
      response = await this.deps.fetch(url, { maxBytes, streaming: true, timeoutMs, signal })
    } catch (error) {
      if (error instanceof SafeFetchError) {
        // The kernel SSRF pin already counted this rejection; the satellite maps
        // it to a fatal 400 without a duplicate guard event (as base_provider does
        // for byok_endpoint_blocked), so this throw is not a satellite guard site.
        //
        // ONE code, two sentences. Unlike the provider endpoints, the remedy here
        // does not change: the caller supplied this URL and has to supply a
        // fetchable one either way, which is also why the non-ok branch below lands
        // on the same code. But safeFetch throws this class for a connection it
        // could not complete as well as for one it would not make, so saying "the
        // SSRF guard blocked it" about a document host that was merely down is a
        // sentence that sends somebody to read a security config for nothing.
        throw new AIException(
          'doc_fetch_blocked',
          isPinRefusal(error)
            ? 'the document URL was blocked by the SSRF guard'
            : 'the document URL could not be fetched',
          {
            cause: error,
          }
        )
      }
      throw error
    }
    if (!response.ok) {
      throw new AIException(
        'doc_fetch_blocked',
        `the document fetch returned HTTP ${response.status}`
      )
    }
    const drained = await this.#drainBounded(response, maxBytes)
    if (!drained.ok) {
      // The same typed class every other failure of this fetch already uses, which is the point of
      // the invariant rather than a detail: a blocked URL, a non-2xx, a mid-transfer read failure
      // and an over-cap body are all `doc_fetch_blocked`, and an empty body was the one failure
      // mode of this fetch that SUCCEEDED. It is the odd one out that the `string` return type made
      // expressible.
      throw new AIException(
        'doc_fetch_blocked',
        'the document fetch returned an empty body, so there is nothing to embed'
      )
    }
    return drained.text
  }

  /**
   * Drain a streamed response body, aborting the transfer (cancelling the reader
   * destroys the pinned socket) the moment the accumulated bytes exceed
   * `maxBytes`. Bounding DURING transfer, not after a full buffer, is what makes
   * `ingestionMaxBytes` a real memory bound rather than a post-mortem rejection.
   *
   * ## Q8: THE RESULT IS A UNION AND "EMPTY" HAS NO SPELLING IN ITS SUCCESS ARM
   *
   * This returned `string`, and it returned the EMPTY string for two different facts: the response
   * carried no body object at all, and the response carried a body that drained to nothing. An
   * ingest of nothing then succeeded as a one-chunk ingest, which is this domain's second instance
   * of an absence conflated with a value.
   *
   * Both reachable outcomes of that were wrong and both are closed here. On a permissive backend an
   * empty row was stored and reported `{ count: 1, inserted: 1 }`. On a strict OpenAI-compatible
   * backend the provider answered 400, which maps to `provider_unavailable`, so `#embedObserved`
   * recorded a FAILURE against a perfectly healthy provider's circuit: an empty document could trip
   * a breaker. Refusing before the dial takes the provider out of the story entirely.
   *
   * **The union alone would not have been enough and the review said so.** It separates "a body
   * object exists" from "no body object", never "empty text" from "non-empty text", and
   * `{ ok: true, text: Buffer.concat([]).toString('utf8') }` type-checks perfectly. So the success
   * arm carries a brand minted only by {@link nonEmptyText}, and the only way to build that arm is
   * to run the mint and handle its `null`. The brand is file-local and unexported, so no call site
   * outside this module can forge one, and `return ''` stops compiling in both places.
   */
  async #drainBounded(response: Response, maxBytes: number): Promise<DrainedDocument> {
    const body = response.body
    // Not `return ''`: no body object is not an empty document, and the two had one spelling.
    if (!body) return { ok: false, reason: 'empty_body' }
    const reader = body.getReader()
    const chunks: Uint8Array[] = []
    let total = 0
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (!value?.byteLength) continue
        total += value.byteLength
        if (total > maxBytes) {
          throw new AIException(
            'invalid_request',
            `the fetched document exceeds ingestionMaxBytes (${maxBytes})`
          )
        }
        chunks.push(value)
      }
    } catch (error) {
      if (error instanceof AIException) throw error
      // A mid-transfer read failure is a failed document fetch (fatal 400), same
      // class as a non-2xx or a blocked URL; never a silent partial embed.
      throw new AIException(
        'doc_fetch_blocked',
        'the document fetch failed while reading the body',
        {
          cause: error,
        }
      )
    } finally {
      // Cancel always: on the over-cap throw it stops the transfer and frees the
      // socket; after a clean end it is a no-op on the drained stream.
      await reader.cancel().catch(() => {})
    }
    const text = nonEmptyText(
      Buffer.concat(chunks.map((c) => Buffer.from(c.buffer, c.byteOffset, c.byteLength))).toString(
        'utf8'
      )
    )
    // The zero-chunk path, which the union alone does not close: a 200 with zero bytes drains to
    // `Buffer.concat([])` and that is the empty string, perfectly assignable to a `text: string`.
    // Reading the mint's `null` is what makes it a refusal instead.
    if (text === null) return { ok: false, reason: 'empty_body' }
    return { ok: true, text }
  }
}

/**
 * A document body that reached its reader with something in it.
 *
 * `declare const` rather than a real `Symbol`, which is the choice `runtime/human_text.ts` argues
 * for `WholeHumanText`: the brand carries nothing at runtime and the value is a plain string that
 * gets chunked, hashed and embedded, so a symbol key would mean a wrapper object and an unwrap at
 * every one of those sites for a claim the type already makes.
 *
 * Unexported on purpose. Nothing outside this module needs to name it, and a brand nobody else can
 * name is one nobody else can cast to, which is the hole `check-ai-invariant-17.mjs` exists to
 * close for the one brand in this package that IS exported.
 */
declare const NON_EMPTY_TEXT: unique symbol

type NonEmptyText = string & { readonly [NON_EMPTY_TEXT]: 'nonEmptyText' }

/** What a drained body is: text that exists, or the one reason it does not. */
type DrainedDocument =
  | { readonly ok: true; readonly text: NonEmptyText }
  | { readonly ok: false; readonly reason: 'empty_body' }

/**
 * The ONE mint. It admits text that has something in it and refuses the rest; it never substitutes,
 * which is the invariant rather than an implementation note.
 *
 * `trim()` decides emptiness, because a document of nothing but whitespace embeds to a vector
 * nobody can retrieve against and stores a row whose content hash is a space. That is a judgement
 * and it is the conservative one: the alternative admits a document the ingest cannot use.
 */
function nonEmptyText(value: string): NonEmptyText | null {
  return value.trim().length === 0 ? null : (value as NonEmptyText)
}

/**
 * The row dedup key: SHA-256 hex over `(model, content)`. The model is first
 * hashed to a fixed 64-hex prefix, so the model/content boundary is unambiguous
 * (no separator a model name or the content could forge a collision across).
 * Folding the model in means the `UNIQUE(source, content_hash)` constraint keys
 * on the embedding that actually produced the vector, so the same content
 * re-embedded under a DIFFERENT model is a new row rather than a swallowed
 * `ON CONFLICT DO NOTHING` no-op that would leave retrieval under the new model
 * empty. `dim` is deterministic per deploy (the migrated `vector(N)`), so it
 * needs no separate term.
 */
function dedupHash(model: string, content: string): string {
  const modelKey = createHash('sha256').update(model).digest('hex')
  return createHash('sha256').update(modelKey).update(content).digest('hex')
}

/** Map a reserve failure to a code, mirroring the streaming spine: quota exceeded -> 402, else fail-closed 503. */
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
