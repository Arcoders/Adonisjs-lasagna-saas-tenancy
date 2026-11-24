import { randomUUID } from 'node:crypto'
import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type EmbeddingIngestionService from './embedding_ingestion_service.js'
import type TenantLivenessWatcher from '../access/tenant_liveness_watcher.js'
import type AiRateLimiter from '../cost/ai_rate_limiter.js'
import { DISABLED_AI_RATE_LIMITER } from '../cost/ai_rate_limiter.js'
import {
  authorizeAiAccess,
  authorizeIngestion,
  resolveRequestTenant,
} from '../access/access_gate.js'
import { runAiGateChain } from '../access/gate_chain.js'
import { enforceEmbeddingResidency } from '../egress/residency_gate.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import {
  auditPrincipalMac,
  auditSourceMac,
  type PrincipalMac,
  type SourceMac,
  noopEmbeddingAuditSink,
  type AiEmbeddingAuditSink,
} from '../audit/audit_seam.js'
import AIException from '../runtime/ai_exception.js'
import type { AiConfig, AIEmbeddingConfig } from '../config/define_config.js'
import {
  AI_BATCH_SUBMITTED_METRIC,
  AI_INGESTION_SUBMITTED_METRIC,
  AI_SOURCE_MAX_CHARS,
  DEFAULT_MAX_BATCH_CHUNKS,
  DEFAULT_MAX_CHUNK_CHARS,
  DEFAULT_MAX_METADATA_BYTES,
} from '../config/constants.js'
import {
  buildBatchJobPayload,
  resolveBatchSettings,
  type AiBatchJobItem,
} from '../async/batch_offload.js'
import {
  buildIngestionJobPayload,
  isValidIngestionJobId,
  offloadConflictsWithInlineInput,
  resolveIngestionOffload,
  shouldOffload,
} from '../async/ingestion_offload.js'
import { requireIngestionQueue } from '../async/ingestion_queue.js'
import type AiIngestionQueue from '../async/ingestion_queue.js'
import { callerModelRejection } from '../audit/caller_bounds.js'

/** The embed request body. Everything else is ignored. */
interface EmbedBody {
  source: string
  input: string[]
  sourceUrl?: string | undefined
  metadata: Record<string, unknown>
  model?: string | undefined
  /** A batch: N documents by URL, each its own provenance root. Empty on a single ingest. */
  items: EmbedBatchItem[]
}

/** One document of a submitted batch, as the request carries it. */
interface EmbedBatchItem {
  source: string
  sourceUrl: string
  metadata: Record<string, unknown>
}

/**
 * The keys one batch item may carry. Closed, unlike the top-level body, and for a
 * specific reason rather than for symmetry: the key a client is most likely to
 * put here by mistake is `input` or `text`, i.e. an attempt to inline the
 * document. Ignoring it would embed whatever the URL served while the caller
 * believed they had sent their own text, and they would never find out.
 */
const BATCH_ITEM_KEYS = new Set(['source', 'sourceUrl', 'metadata'])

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
 * The `/ai/embed` ingest choke point. The order it runs in is not written here: it
 * declares its stages and {@link runAiGateChain} runs them in the one order every
 * priced operation shares (authorize first, so a denied caller reserves nothing;
 * the ingestion write gate before the body is read; the rate limit before any
 * reservation; the intent row before the embedding egress). What is left here is
 * what only an ingest knows.
 *
 * Returns JSON, not SSE. Idempotency is durable at the store (`UNIQUE(source,
 * content_hash)`), so a retry re-embeds but never double-writes and no
 * `Idempotency-Key` header is required. Instantiated per request (stateless).
 */
export default class AiEmbedController {
  constructor(private readonly deps: AiEmbedControllerDeps) {}

  async embed(ctx: HttpContext): Promise<void> {
    const ai = this.deps.config
    // The RAW principal, held until a stage that knows the tenant. A tenant-scoped MAC cannot
    // be derived before the tenant is resolved, and the gate chain resolves it: this used to be a
    // digest taken at the top because an unkeyed hash needed nothing but the identifier.
    const principal = resolvePrincipal(ctx, ai)
    // Captured for the failure row, which may fire before the body was ever parsed
    // (a denied ingestion gate refuses two stages earlier than that). Null then,
    // and a null source hash on such a row is the truth: no document was named.
    let requestedModel: string | null = null
    let requestedSource: string | null = null
    // Captured at validate so a submit that fails AFTER the intent rows were
    // written can close every one of them. A batch writes N intent rows, and N
    // rows left open by one failure row that names no document is a chain an
    // auditor cannot read.
    let batchSources: string[] = []

    await runAiGateChain<null, EmbedBody, null, null>({
      op: 'embedding',
      ctx,
      config: ai,
      policyEngine: this.deps.policyEngine,
      liveness: this.deps.liveness,
      stages: {
        // The ingestion WRITE gate, past the membership gate: may this caller write
        // to the tenant's vector index at all.
        authorize: async ({ tenant }) => {
          await authorizeIngestion(ctx, tenant, ai)
          return null
        },
        validate: () => {
          const body = parseEmbedBody(ctx.request.body(), ai?.embedding)
          if (offloadConflictsWithInlineInput(body, this.#offload())) {
            // Refused rather than half-served. The job payload carries no document
            // text, so the inline chunks have nowhere to travel: embedding them now
            // and the document later would give one request two outcomes and two
            // audit rows, and dropping them would lose caller data without saying so.
            invalid('an async ingest takes a sourceUrl or an input array, not both')
          }
          requestedModel = body.model ?? null
          batchSources = body.items.map((item) => item.source)
          // Null for a batch: N documents were named and no single hash is the
          // truth about which. The per-item rows below carry the real ones.
          requestedSource = body.items.length > 0 ? null : body.source
          return body
        },
        // Durable at the store instead (`UNIQUE(source, content_hash)`), so a retry
        // re-embeds but never double-writes and no Idempotency-Key is required.
        replay: null,
        // An ingest goes to the embedding backend the host configured; there is no
        // per-request choice of provider or model to make.
        select: null,
        // Residency refuses shipping documents to a remote embedding backend when
        // the tenant is `local-only`, before the rate limiter, so a refused caller
        // spends nothing.
        residency: ({ scope, tenant, policy }) =>
          enforceEmbeddingResidency(scope, tenant, ai, policy),
        rateLimit: ({ tenant }) =>
          (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({
            op: 'embed',
            tenantId: tenant.id,
            fingerprint: this.deps.ingestion.providerFingerprint,
          }),
        // An ingest reserves inside its own reserve/embed/store/settle machine,
        // which holds tokens rather than currency.
        cost: null,
        // The durable intent row, FAIL-CLOSED, before the embedding egress. An
        // ingest reserves budget, ships documents to a remote backend and writes
        // rows; a crash between the provider call and the settled write would
        // otherwise leave no record that any of it happened.
        intent: async ({ tenant, body, open }) => {
          // One row per DOCUMENT, which for a batch is N rows before the 202. The
          // alternative, one row for the batch, would leave the worker's per-item
          // completion rows with nothing to close and no way to tell a document
          // that was never attempted from one that was.
          //
          // R7 (D13-I7). `open(source)` IS CALLED BESIDE EVERY APPEND, and the runner's own list
          // of what it minted is what the failure path fans out over. The loop still iterates a
          // data variable HERE, which is correct: this is the code that decides how many rows to
          // write. What it no longer does is let the FAILURE path re-derive that number from the
          // same variable, which is where it was wrong, because `batchSources` says nothing about
          // how many rows were actually appended before a throw.
          const sources = body.items.length > 0 ? batchSources : [body.source]
          for (const source of sources) {
            open(source)
            await this.#audit().append({
              ...this.#auditBase(tenant.id, principal, source),
              model: body.model ?? null,
              dimension: 0,
              embeddingsCount: 0,
              tokens: 0,
              outcome: 'intent',
              reason: null,
              occurredAt: new Date().toISOString(),
              latencyMs: null,
            })
          }
        },
        perform: async ({ tenant, body, signal }) => {
          // A batch is ALWAYS queued. There is no inline branch to fall back to,
          // because twenty-five document fetches inside one request is precisely
          // the deadline the offload exists to remove; an unwired queue is a
          // retryable 503 rather than a quiet decision to do it anyway.
          if (body.items.length > 0) {
            const queue = requireIngestionQueue(this.deps.ingestionQueue, tenant.id)
            const jobId = await this.#submitBatch(
              queue,
              tenant,
              body,
              auditPrincipalMac(tenant.id, principal),
              signal
            )
            ctx.response.status(202).send({ jobId, state: 'queued', total: body.items.length })
            return
          }

          const auditBase = this.#auditBase(tenant.id, principal, body.source)

          // The async branch. It reserves BEFORE it enqueues, so the 402 for a
          // tenant that cannot afford the work arrives instead of the 202, never
          // after it. A queue that will not take the job is a fail-closed 503:
          // running inline after promising a job id would re-impose the very
          // request deadline the offload exists to remove.
          if (shouldOffload(body, this.#offload()) && this.deps.ingestionQueue) {
            const jobId = await this.#submitOffloaded(
              tenant,
              body,
              auditPrincipalMac(tenant.id, principal),
              signal
            )
            ctx.response.status(202).send({ jobId, state: 'queued' })
            return
          }

          const startedAt = Date.now()
          const result = await this.deps.ingestion.ingest(
            tenant,
            {
              source: body.source,
              input: body.input,
              sourceUrl: body.sourceUrl,
              metadata: body.metadata,
              model: body.model,
              actorHash: auditPrincipalMac(tenant.id, principal),
            },
            signal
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
        },
      },
      // R7. ONE ROW, AND THE LOOP IS GONE. The docblock this replaces promised "one failure row
      // per document that got an intent row" and had no mechanism behind the sentence: it
      // reconstructed the fan-out from `batchSources`, a data variable that says nothing about
      // how many rows were written, so a batch refused BEFORE the intent stage wrote N failure
      // rows closing zero intent rows. The runner calls this once per intent the stage actually
      // opened, so there is no N in scope to get wrong, and the promise is the type's statement.
      auditFailureFor: async ({ tenant }, opened, error) => {
        await this.#auditFailure(
          {
            tenantId: tenant.id,
            actorHash: auditPrincipalMac(tenant.id, principal),
            // `requestedSource` is the one a single ingest named, and it is null for a batch and
            // for a request that died before `validate`, which is what the null row means.
            sourceHash: auditSourceMac(tenant.id, opened?.source ?? requestedSource),
          },
          requestedModel,
          error
        )
      },
    })
  }

  /** The resolved offload posture. Read in two stages, so it is resolved in one place. */
  #offload(): ReturnType<typeof resolveIngestionOffload> {
    return resolveIngestionOffload(this.deps.config?.embedding?.ingestion)
  }

  /** The non-PII attribution base every embed row shares. */
  #auditBase(
    tenantId: string,
    principal: string | null,
    source: string
  ): { tenantId: string; actorHash: PrincipalMac | null; sourceHash: SourceMac | null } {
    return {
      tenantId,
      actorHash: auditPrincipalMac(tenantId, principal),
      sourceHash: auditSourceMac(tenantId, source),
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
    await authorizeIngestion(ctx, tenant, ai)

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
    principalHash: string | null,
    signal: AbortSignal
  ): Promise<string> {
    const holds = await this.deps.ingestion.reserveForOffload(tenant, { model: body.model }, signal)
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

  /**
   * Reserve for every document, mint the id, enqueue.
   *
   * Each item gets its OWN reservation pair rather than the batch getting one big
   * hold. It costs two Redis round trips per document on a request that is already
   * writing an audit row per document, and it buys the property that makes batches
   * survivable: the worker settles each item as it finishes, so a batch whose
   * worker dies at document thirty is charged for thirty documents rather than for
   * nothing. One shared hold settled at the end would make the other twenty
   * document embeds free, at exactly the scale where free work is expensive.
   *
   * Every early exit gives back what it has already reserved, rather than leaving
   * it to the reservation TTL. The TTL is the backstop for a worker that vanished,
   * not an excuse to sit on twenty-five documents' worth of a tenant's budget for a
   * submit we know did not happen.
   */
  async #submitBatch(
    queue: AiIngestionQueue,
    tenant: TenantModelContract,
    body: EmbedBody,
    principalHash: string | null,
    signal: AbortSignal
  ): Promise<string> {
    const items: AiBatchJobItem[] = []
    try {
      for (const item of body.items) {
        const holds = await this.deps.ingestion.reserveForOffload(
          tenant,
          { model: body.model },
          signal
        )
        items.push({
          source: item.source,
          sourceUrl: item.sourceUrl,
          metadata: item.metadata,
          tokenReservation: holds.tokenReservation,
          costReservation: holds.costReservation,
        })
      }
    } catch (error) {
      await this.#releaseBatchHolds(items)
      throw error
    }

    const payload = buildBatchJobPayload({
      tenantId: tenant.id,
      items,
      model: body.model ?? null,
      actorHash: principalHash,
      submittedAt: new Date().toISOString(),
    })
    // Q7 REMOVED THE CHECK THAT USED TO SIT HERE, and the removal is the invariant rather than a
    // simplification. It read `batchPayloadTooLarge(payload)`, which bounded the batch SHAPE, so
    // the single-ingest submit two methods up had no bound at all. The ceiling is applied at the
    // dispatch site now, inside `AiIngestionQueue`, where it covers every shape that reaches Redis
    // including the ones nobody has written yet. The refusal still releases these holds, because
    // the `catch` below already gives them back for a dispatch that fails and an over-large
    // payload now unwinds through exactly that path.
    const jobId = (this.deps.newJobId ?? randomUUID)()
    try {
      await queue.submitBatch(payload, jobId)
    } catch (error) {
      await this.#releaseBatchHolds(items)
      throw error
    }
    this.#emitMetric(tenant.id, AI_BATCH_SUBMITTED_METRIC, 1)
    return jobId
  }

  /** Give back every hold a half-built batch placed. Best-effort, like the single path's. */
  async #releaseBatchHolds(items: readonly AiBatchJobItem[]): Promise<void> {
    for (const item of items) {
      await this.deps.ingestion
        .releaseOffloadHolds({
          tokenReservation: item.tokenReservation,
          costReservation: item.costReservation,
        })
        .catch(() => {})
    }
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
    base: { tenantId: string; actorHash: PrincipalMac | null; sourceHash: SourceMac | null },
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

  // A batch first, because it changes what the rest of the body may say. It is a
  // THIRD mutually exclusive shape beside inline chunks and a single URL, and the
  // three are separated here rather than resolved by precedence: guessing which
  // one a mixed request meant is how one request gets two outcomes.
  const items = parseBatchItems(body, embedding)
  if (items.length > 0) {
    if (body.input !== undefined) {
      invalid('a batch takes items or an input array, not both')
    }
    if (body.sourceUrl !== undefined) {
      invalid('a batch takes items or a sourceUrl, not both')
    }
    if (body.source !== undefined) {
      // Refused rather than ignored: each item already carries the `source` that
      // is its provenance root and its rollback unit, and a batch-level one would
      // be a second meaning for the same word that nothing would ever store.
      invalid('a batch names its source per item, so the body must not carry a top-level source')
    }
    return { source: '', input: [], metadata: {}, items, model: parseModel(body) }
  }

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

  return {
    source: body.source,
    input,
    sourceUrl,
    metadata,
    model: parseModel(body),
    items: [],
  }
}

function parseModel(body: Record<string, unknown>): string | undefined {
  // X5. ONE RULE, FOUR SURFACES, and the length is the half that was missing: this read
  // `body.model.length === 0` and nothing else, so an oversized name passed every parser
  // and was truncated into the append-only trail by `boundAuditStrings`. The row then says,
  // for ever, that the request asked for a model it did not ask for. Fail-closed here
  // because the caller is still there to be told; fail-open at the writer because a row that
  // does not survive is the worse defect.
  const modelRejection = callerModelRejection(body.model)
  if (modelRejection !== undefined) invalid(modelRejection)
  return body.model as string | undefined
}

/**
 * Parse and bound the batch, or return an empty list when the body is not one.
 *
 * The offload gate is here rather than at the call site because "batches are off"
 * is the answer to a body that named items, not to a request that made it as far
 * as dispatch: a host with the offload off gets a 400 that names the setting
 * instead of a 202 for work nothing will ever run.
 */
function parseBatchItems(
  body: Record<string, unknown>,
  embedding: AIEmbeddingConfig | undefined
): EmbedBatchItem[] {
  if (body.items === undefined) return []
  if (!Array.isArray(body.items) || body.items.length === 0) {
    invalid('items, when set, must be a non-empty array of { source, sourceUrl }')
  }
  if (embedding?.ingestion?.enabled !== true) {
    invalid(
      'a batch ingest requires config.ai.embedding.ingestion.enabled, because a batch is always queued'
    )
  }

  const { maxDocuments } = resolveBatchSettings(embedding.ingestion)
  if (body.items.length > maxDocuments) {
    invalid(`items has more than maxDocuments (${maxDocuments}) documents`)
  }
  const maxMetadataBytes = embedding.maxMetadataBytes ?? DEFAULT_MAX_METADATA_BYTES

  return body.items.map((raw, index) => {
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      invalid(`items[${index}] must be an object`)
    }
    const item = raw as Record<string, unknown>
    const unknown = Object.keys(item).filter((key) => !BATCH_ITEM_KEYS.has(key))
    if (unknown.length > 0) {
      invalid(
        `items[${index}] carries unsupported keys (${unknown.sort().join(', ')}); a batch item names a document by URL and cannot carry inline text`
      )
    }
    if (typeof item.source !== 'string' || item.source.length === 0) {
      invalid(`items[${index}].source must be a non-empty string`)
    }
    if (item.source.length > AI_SOURCE_MAX_CHARS) {
      invalid(`items[${index}].source must be at most ${AI_SOURCE_MAX_CHARS} characters`)
    }
    if (typeof item.sourceUrl !== 'string' || item.sourceUrl.length === 0) {
      invalid(`items[${index}].sourceUrl must be a non-empty string`)
    }
    let metadata: Record<string, unknown> = {}
    if (item.metadata !== undefined) {
      if (
        typeof item.metadata !== 'object' ||
        item.metadata === null ||
        Array.isArray(item.metadata)
      ) {
        invalid(`items[${index}].metadata, when set, must be a JSON object`)
      }
      // Bounded PER ITEM, the same way a single ingest's is. The product is what
      // the payload ceiling catches, once the reservations are attached to it.
      if (Buffer.byteLength(JSON.stringify(item.metadata), 'utf8') > maxMetadataBytes) {
        invalid(`items[${index}].metadata exceeds maxMetadataBytes (${maxMetadataBytes})`)
      }
      metadata = item.metadata as Record<string, unknown>
    }
    return { source: item.source, sourceUrl: item.sourceUrl, metadata }
  })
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
