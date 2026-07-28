import { randomUUID } from 'node:crypto'
import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/saas-tenancy/types'
import type EmbeddingIngestionService from '../services/embedding_ingestion_service.js'
import type TenantLivenessWatcher from '../services/tenant_liveness_watcher.js'
import type AiRateLimiter from '../services/ai_rate_limiter.js'
import { DISABLED_AI_RATE_LIMITER } from '../services/ai_rate_limiter.js'
import { authorizeAiAccess, authorizeIngestion, resolveRequestTenant } from './access_gate.js'
import { enforceEmbeddingResidency } from '../services/residency_gate.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import {
  hashAuditPrincipal,
  noopEmbeddingAuditSink,
  type AiEmbeddingAuditSink,
} from './audit_seam.js'
import AIException from '../exceptions/ai_exception.js'
import type { AiConfig, AIEmbeddingConfig } from '../define_config.js'
import {
  AI_INGESTION_SUBMITTED_METRIC,
  AI_SOURCE_MAX_CHARS,
  DEFAULT_MAX_BATCH_CHUNKS,
  DEFAULT_MAX_CHUNK_CHARS,
  DEFAULT_MAX_METADATA_BYTES,
} from '../constants.js'
import {
  buildIngestionJobPayload,
  isValidIngestionJobId,
  offloadConflictsWithInlineInput,
  resolveIngestionOffload,
  shouldOffload,
} from '../services/ingestion_offload.js'
import type AiIngestionQueue from '../services/ingestion_queue.js'

/** The embed request body. Everything else is ignored. */
interface EmbedBody {
  source: string
  input: string[]
  sourceUrl?: string | undefined
  metadata: Record<string, unknown>
  model?: string | undefined
}

export interface AiEmbedControllerDeps {
  ingestion: EmbeddingIngestionService
  liveness: TenantLivenessWatcher
  config: AiConfig | undefined
  /** The per-key request rate limiter. Default: a disabled limiter. */
  rateLimiter?: AiRateLimiter
  /** The attribution seam. Default: the no-op sink. */
  audit?: AiEmbeddingAuditSink | undefined
  /** The regulatory-policy engine. Absent (or no config.ai.compliance) leaves the egress ungoverned, as before. */
  policyEngine?: AiPolicyEngine | undefined
  /**
   * The async-offload queue seam. Absent leaves the offload unreachable no matter
   * what the config says, which is the right way round: an unwired queue must not
   * make `enabled: true` silently mean "run inline anyway".
   */
  ingestionQueue?: AiIngestionQueue | undefined
  /** Mints a job id. Injected so a spec gets a deterministic one. Default: a random UUID. */
  newJobId?: () => string
  /** Integer metric sink for the offload counters. Default: a no-op. */
  emitMetric?: (tenantId: string, name: string, value: number) => void
}

/**
 * The `/ai/embed` ingest choke point, mirroring the chat controller's
 * sequence: authorize FIRST (a denied caller reserves nothing), then the write
 * gate, then validate the body, rate-limit the provider key, and hand a
 * validated request to the ingestion service (which owns reserve/embed/store/
 * settle). Returns JSON, not SSE. Idempotency is durable at the store
 * (`UNIQUE(source, content_hash)`), so a retry re-embeds but never double-writes;
 * no `Idempotency-Key` header is required. Instantiated per request (stateless).
 */
export default class AiEmbedController {
  constructor(private readonly deps: AiEmbedControllerDeps) {}

  async embed(ctx: HttpContext): Promise<void> {
    const ai = this.deps.config

    // 1. Tenant + membership gate + the ingestion write gate + data residency
    //    (403s, before any cost). Residency refuses shipping documents
    //    to a remote embedding backend when the tenant is `local-only`, before
    //    the rate limiter, so a refused caller spends nothing.
    const tenant = await resolveRequestTenant(ctx)
    await authorizeAiAccess(ctx, tenant, ai)
    await authorizeIngestion(ctx, tenant, ai?.embedding)
    await enforceEmbeddingResidency(
      tenant,
      ai,
      await this.deps.policyEngine?.forRequest(ctx, tenant)
    )

    // 2. Request validation (400s, still before any cost).
    const body = parseEmbedBody(ctx.request.body(), ai?.embedding)
    const offload = resolveIngestionOffload(ai?.embedding?.ingestion)
    if (offloadConflictsWithInlineInput(body, offload)) {
      // Refused rather than half-served. The job payload carries no document text,
      // so the inline chunks have nowhere to travel: embedding them now and the
      // document later would give one request two outcomes and two audit rows, and
      // dropping them would lose caller data without saying so.
      invalid('an async ingest takes a sourceUrl or an input array, not both')
    }
    const principalHash = hashAuditPrincipal(resolvePrincipal(ctx, ai))

    const auditBase = {
      tenantId: tenant.id,
      actorHash: principalHash,
      sourceHash: hashAuditPrincipal(body.source),
    }

    const liveness = this.deps.liveness.acquire(tenant.id)
    try {
      // 3. Per-key request rate limit, before any reservation or byte.
      await (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({
        op: 'embed',
        tenantId: tenant.id,
        fingerprint: this.deps.ingestion.providerFingerprint,
      })

      // 4. The durable intent row, FAIL-CLOSED, before the embedding egress. An
      //    ingest reserves budget, ships documents to a remote backend and writes
      //    rows; a crash between the provider call and the settled write would
      //    otherwise leave no record that any of it happened.
      await this.#audit().append({
        ...auditBase,
        model: body.model ?? null,
        dimension: 0,
        embeddingsCount: 0,
        tokens: 0,
        outcome: 'intent',
        reason: null,
        occurredAt: new Date().toISOString(),
        latencyMs: null,
      })

      // 5a. The async branch. It reserves BEFORE it enqueues, so the 402 for a
      //     tenant that cannot afford the work arrives instead of the 202, never
      //     after it. A queue that will not take the job is a fail-closed 503:
      //     running inline after promising a job id would re-impose the very
      //     request deadline the offload exists to remove.
      if (shouldOffload(body, offload) && this.deps.ingestionQueue) {
        const jobId = await this.#submitOffloaded(tenant, body, principalHash)
        ctx.response.status(202).send({ jobId, state: 'queued' })
        return
      }

      // 5b. The fail-closed reserve/embed/store/settle machine.
      const startedAt = Date.now()
      const result = await this.deps.ingestion.ingest(
        tenant,
        {
          source: body.source,
          input: body.input,
          sourceUrl: body.sourceUrl,
          metadata: body.metadata,
          model: body.model,
          actorHash: principalHash,
        },
        liveness.signal
      )

      await this.#audit().append({
        ...auditBase,
        model: result.model,
        dimension: result.dimension,
        embeddingsCount: result.count,
        tokens: result.tokens,
        outcome: 'completed',
        reason: null,
        occurredAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      })
      ctx.response.status(200).send({
        ids: result.ids,
        count: result.count,
        inserted: result.inserted,
        model: result.model,
        dimension: result.dimension,
      })
    } catch (error) {
      await this.#auditFailure(auditBase, body.model ?? null, error)
      if (error instanceof AIException) {
        // A refusal that knows when it will stop refusing says so (the provider-health
        // circuit is the one that does today), rather than leaving the client to guess.
        if (error.retryAfterSeconds !== undefined) {
          ctx.response.header('Retry-After', String(error.retryAfterSeconds))
        }
        ctx.response.status(error.httpStatus).send({ error: error.aiCode })
        return
      }
      throw error
    } finally {
      liveness.dispose()
    }
  }

  /**
   * Read one submitted ingest's status from the tenant's own queue.
   *
   * Behind the same two gates as the write (`authorizeAiAccess` then
   * `authorizeIngestion`): a job's progress is part of the ingestion surface, and
   * a caller who may not write to the index has no business watching what was
   * written to it. Everything unfindable answers 404 alike, so the route cannot
   * be used to learn whether another tenant's job id exists.
   */
  async jobStatus(ctx: HttpContext): Promise<void> {
    const ai = this.deps.config
    const tenant = await resolveRequestTenant(ctx)
    await authorizeAiAccess(ctx, tenant, ai)
    await authorizeIngestion(ctx, tenant, ai?.embedding)

    const queue = this.deps.ingestionQueue
    if (!queue || !resolveIngestionOffload(ai?.embedding?.ingestion).enabled) {
      ctx.response.status(404).send({ error: 'ingestion_async_disabled' })
      return
    }

    // Shape-checked before Redis is touched: the ids this package mints are UUIDs,
    // so anything else is a probe and is answered without a round trip.
    const id = ctx.request.param('id') as unknown
    if (!isValidIngestionJobId(id)) {
      ctx.response.status(404).send({ error: 'ingestion_job_not_found' })
      return
    }

    let status
    try {
      status = await queue.status(tenant.id, id)
    } catch {
      // A queue read is not a decision, so this is reported rather than thrown: the
      // caller learns the backend is down and retries, and nothing about the job's
      // real state is invented in the meantime.
      ctx.response.status(503).send({ error: 'ingestion_queue_unavailable' })
      return
    }
    if (!status) {
      ctx.response.status(404).send({ error: 'ingestion_job_not_found' })
      return
    }
    ctx.response.status(200).send(status)
  }

  /**
   * Place the holds, mint the id, enqueue. A dispatch failure gives the holds back
   * immediately rather than leaving them to the reservation TTL: the TTL is the
   * backstop for a job that vanished, not an excuse to sit on budget for a submit
   * we know did not happen.
   */
  async #submitOffloaded(
    tenant: TenantModelContract,
    body: EmbedBody,
    principalHash: string | null
  ): Promise<string> {
    const holds = await this.deps.ingestion.reserveForOffload(tenant, { model: body.model })
    const jobId = (this.deps.newJobId ?? randomUUID)()
    try {
      await this.deps.ingestionQueue!.submit(
        buildIngestionJobPayload({
          tenantId: tenant.id,
          source: body.source,
          sourceUrl: body.sourceUrl!,
          metadata: body.metadata,
          model: body.model ?? null,
          actorHash: principalHash,
          tokenReservation: holds.tokenReservation,
          costReservation: holds.costReservation,
          submittedAt: new Date().toISOString(),
        }),
        jobId
      )
    } catch (error) {
      await this.deps.ingestion.releaseOffloadHolds(holds).catch(() => {})
      throw error
    }
    this.#emitMetric(tenant.id, AI_INGESTION_SUBMITTED_METRIC, 1)
    return jobId
  }

  #emitMetric(tenantId: string, name: string, value: number): void {
    try {
      this.deps.emitMetric?.(tenantId, name, value)
    } catch {
      /* best-effort: telemetry never breaks the request it describes */
    }
  }

  #audit(): AiEmbeddingAuditSink {
    return this.deps.audit ?? noopEmbeddingAuditSink
  }

  /**
   * Best-effort failure attribution. The SUCCESS audit above is strict fail-closed
   * (it runs before the 200, so a write outage becomes a 503, never a silent 200).
   * A failure has no completed action to attribute, so a failing audit here must
   * not mask the real error status; and when the audit ITSELF is what failed (the
   * success append threw `audit_write_failed`), re-auditing only fails again and
   * double-trips the guard, so it is skipped. The writer already tripped
   * `guard.ai_audit_write_failed` on the outage.
   */
  async #auditFailure(
    base: { tenantId: string; actorHash: string | null; sourceHash: string | null },
    model: string | null,
    error: unknown
  ): Promise<void> {
    const code = error instanceof AIException ? error.aiCode : null
    if (code === 'audit_write_failed') return
    try {
      await this.#audit().append({
        ...base,
        model,
        dimension: 0,
        embeddingsCount: 0,
        tokens: 0,
        outcome: 'failed_preflight',
        reason: code ?? 'error',
        occurredAt: new Date().toISOString(),
        latencyMs: null,
      })
    } catch {
      /* best-effort: never let a failed failure-audit mask the original error */
    }
  }
}

function invalid(message: string): never {
  throw new AIException('invalid_request', message)
}

/**
 * Validate the embed body shape and bounds before any reservation or provider
 * call. `source` is required; `input` is an array of non-empty chunks bounded by
 * `maxChunkChars` and `maxBatchChunks`; a request must carry at least one of
 * `input` or `sourceUrl`. Error messages name the field, never echo content.
 */
function parseEmbedBody(raw: unknown, embedding: AIEmbeddingConfig | undefined): EmbedBody {
  if (typeof raw !== 'object' || raw === null) {
    invalid('the embed body must be a JSON object')
  }
  const body = raw as Record<string, unknown>

  if (typeof body.source !== 'string' || body.source.length === 0) {
    invalid('source must be a non-empty string')
  }
  if (body.source.length > AI_SOURCE_MAX_CHARS) {
    invalid(`source must be at most ${AI_SOURCE_MAX_CHARS} characters`)
  }

  const maxChunkChars = embedding?.maxChunkChars ?? DEFAULT_MAX_CHUNK_CHARS
  const maxBatchChunks = embedding?.maxBatchChunks ?? DEFAULT_MAX_BATCH_CHUNKS
  let input: string[] = []
  if (body.input !== undefined) {
    if (!Array.isArray(body.input)) invalid('input, when set, must be an array of strings')
    if (body.input.length > maxBatchChunks) {
      invalid(`input has more than maxBatchChunks (${maxBatchChunks}) chunks`)
    }
    input = body.input.map((chunk, index) => {
      if (typeof chunk !== 'string' || chunk.length === 0) {
        invalid(`input[${index}] must be a non-empty string`)
      }
      if (chunk.length > maxChunkChars) {
        invalid(`input[${index}] exceeds maxChunkChars (${maxChunkChars})`)
      }
      return chunk
    })
  }

  let sourceUrl: string | undefined
  if (body.sourceUrl !== undefined) {
    if (typeof body.sourceUrl !== 'string' || body.sourceUrl.length === 0) {
      invalid('sourceUrl, when set, must be a non-empty string')
    }
    sourceUrl = body.sourceUrl
  }

  if (input.length === 0 && sourceUrl === undefined) {
    invalid('an embed needs a non-empty input array or a sourceUrl')
  }

  let metadata: Record<string, unknown> = {}
  if (body.metadata !== undefined) {
    if (
      typeof body.metadata !== 'object' ||
      body.metadata === null ||
      Array.isArray(body.metadata)
    ) {
      invalid('metadata, when set, must be a JSON object')
    }
    const maxMetadataBytes = embedding?.maxMetadataBytes ?? DEFAULT_MAX_METADATA_BYTES
    if (Buffer.byteLength(JSON.stringify(body.metadata), 'utf8') > maxMetadataBytes) {
      invalid(`metadata exceeds maxMetadataBytes (${maxMetadataBytes})`)
    }
    metadata = body.metadata as Record<string, unknown>
  }

  if (body.model !== undefined && (typeof body.model !== 'string' || body.model.length === 0)) {
    invalid('model, when set, must be a non-empty string')
  }

  return {
    source: body.source,
    input,
    sourceUrl,
    metadata,
    model: body.model as string | undefined,
  }
}

/** The principal for provenance/attribution, or null when none is resolvable. */
function resolvePrincipal(ctx: HttpContext, ai: AiConfig | undefined): string | null {
  const raw = ai?.resolvePrincipal
    ? ai.resolvePrincipal(ctx)
    : (ctx as { auth?: { user?: { id?: unknown } } }).auth?.user?.id
  if (raw === null || raw === undefined) return null
  const principal = String(raw)
  return principal.length > 0 ? principal : null
}
