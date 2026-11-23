import { countOf, type ReportedCount } from './reported_count.js'
import {
  AI_BATCH_ITEM_FIELDS,
  AI_BATCH_PAYLOAD_FIELDS,
  AI_QUEUE_PAYLOAD_MAX_BYTES,
  AI_BATCH_PAYLOAD_VERSION,
  AI_MAX_BATCH_DOCUMENTS_CEILING,
  DEFAULT_MAX_BATCH_DOCUMENTS,
} from '../config/constants.js'
import { carriedReservation } from './ingestion_offload.js'
import type { AIIngestionConfig } from '../config/define_config.js'
import type { AIErrorCode } from '../runtime/ai_exception.js'
// Type-only for the same reason `ingestion_offload.ts` says: a VALUE import of
// core's `/services` barrel eagerly loads `@adonisjs/redis`, which throws in a
// bare unit runner.
import type { QuotaReservation } from '@adonisjs-lasagna/sol/metering'
import { callerModelRejection } from '../audit/caller_bounds.js'

/**
 * Batched ingestion, as pure payload + decision logic.
 *
 * ## Why a batch is a list of URLs and not a list of documents
 *
 * `ingestion_offload.ts` argues in writing that an inline ingest must not ride
 * the queue, because the job payload carries no document text and putting it
 * there would make Redis an unmanaged copy of everything anybody ever ingested.
 * A batch is where that rule is under the most pressure and where excepting it
 * would cost the most, so it is respected instead: every item names a URL, and
 * the worker fetches it through the same IP-pinned fetch, with the pin evaluated
 * at the moment of the connection. The honest limit, and it belongs in the docs
 * rather than in a footnote: a host that cannot serve its documents by URL cannot
 * use batches.
 *
 * ## Why every item carries its own reservation pair
 *
 * The obvious shape is one big hold sized `items × worst case`, settled once at
 * the end. It is wrong in a way that only shows up at batch scale. A worker that
 * dies at item 30 of 50 has embedded thirty documents and settled nothing, so
 * thirty documents were free and the budget that was supposed to stop the
 * fifty-first never learns. Per-item holds make each item settle as it finishes,
 * which means a crashed batch is charged for exactly what it did.
 *
 * It also means the worker runs each item through `runOffloaded` UNCHANGED —
 * the same fetch, the same second cost gate, the same settle-and-release
 * discipline the single-document path has been running all along. A batch adds
 * iteration, per-item accounting and progress; it does not add a second money
 * machine to keep in step with the first.
 */

/** One document in a submitted batch. Its reservations are placed at submit and settled by the worker. */
export interface AiBatchJobItem {
  /** This document's provenance root and rollback unit. Per item, never shared: a batch of fifty contracts is fifty rollback units. */
  readonly source: string
  /** Re-fetched inside the job, through the same IP-pinned fetch, never carried resolved. */
  readonly sourceUrl: string
  /** Host-supplied, already bounded by `maxMetadataBytes` at submit. */
  readonly metadata: Record<string, unknown>
  /** This item's `aiTokens` hold. The worker settles and releases it as the item finishes. */
  readonly tokenReservation: QuotaReservation
  /** This item's currency hold, or null when the cost governor is not configured. */
  readonly costReservation: QuotaReservation | null
}

/** The queued batch. One model, one actor, N documents. */
export interface AiBatchJobPayload {
  readonly v: number
  readonly tenantId: string
  readonly items: readonly AiBatchJobItem[]
  readonly model: string | null
  /** SHA-256 of the principal, never the raw id (the same value the audit rows carry). */
  readonly actorHash: string | null
  readonly submittedAt: string
}

/** Resolved batch settings. */
export interface BatchSettings {
  readonly maxDocuments: number
}

/**
 * Fold `config.ai.embedding.ingestion` into resolved batch settings. Boot already
 * bounded the value, so the clamp here is the second line rather than the first.
 */
export function resolveBatchSettings(ingestion: AIIngestionConfig | undefined): BatchSettings {
  const requested = ingestion?.maxDocuments ?? DEFAULT_MAX_BATCH_DOCUMENTS
  return {
    maxDocuments: Math.min(Math.max(1, Math.floor(requested)), AI_MAX_BATCH_DOCUMENTS_CEILING),
  }
}

/** Build the payload. The one construction site, so the closed field set has one author. */
export function buildBatchJobPayload(input: {
  tenantId: string
  items: readonly AiBatchJobItem[]
  model: string | null
  actorHash: string | null
  submittedAt: string
}): AiBatchJobPayload {
  return {
    v: AI_BATCH_PAYLOAD_VERSION,
    tenantId: input.tenantId,
    items: input.items,
    model: input.model,
    actorHash: input.actorHash,
    submittedAt: input.submittedAt,
  }
}

/**
 * The serialized size of a payload about to be dispatched.
 *
 * Returned rather than enforced so the caller owns the error class, same as the
 * parser's rejections. `maxDocuments` bounds the item COUNT and
 * `maxMetadataBytes` bounds ONE item's metadata; neither bounds their product,
 * and Redis will accept a multi-megabyte job without complaining once.
 *
 * **Q7 TOOK THE PREDICATE AND LEFT THE COUNTER.** `batchPayloadTooLarge` lived here, was called
 * from the controller, and bounded one payload SHAPE, which is precisely why the single-ingest
 * submit beside it had no bound at all. The ceiling is applied at the dispatch site now, by
 * `AiIngestionQueue`'s one bounded dispatch, so it covers every shape that reaches Redis including
 * the ones nobody has written yet. This counter survives because the parse side needs the same
 * number on the way back in.
 */
export function batchPayloadBytes(payload: AiBatchJobPayload): number {
  return Buffer.byteLength(JSON.stringify(payload), 'utf8')
}

export type BatchPayloadRejection = { readonly ok: false; readonly reason: string }
export type BatchPayloadAcceptance = { readonly ok: true; readonly payload: AiBatchJobPayload }

/**
 * Parse an untrusted batch payload off the queue, fail-closed, unknown key first
 * and version second — the same order and the same reasoning as
 * `parseIngestionJobPayload`. A worker reads whatever is in Redis, and that
 * includes a payload written by a different build mid-rolling-deploy.
 *
 * The item list is checked ELEMENT BY ELEMENT rather than by sampling or by
 * length: one malformed item in a legal-looking list is the whole hazard, and a
 * check that only looked at the array would let it through to a fetch.
 */
export function parseBatchJobPayload(raw: unknown): BatchPayloadAcceptance | BatchPayloadRejection {
  // Q7: THE SAME CEILING ON THE WAY BACK IN, BEFORE ANY FIELD IS READ. A worker reads whatever is
  // in Redis, which includes a payload written by a different build mid-rolling-deploy and a
  // payload written before the dispatch site had a bound at all. Checking it here costs one
  // serialization and buys that the parse loop below, which walks items element by element, cannot
  // be handed a multi-megabyte object to walk.
  const bytes = Buffer.byteLength(JSON.stringify(raw), 'utf8')
  if (bytes > AI_QUEUE_PAYLOAD_MAX_BYTES) {
    return { ok: false, reason: `payload_too_large:${bytes}` }
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: 'payload_not_object' }
  }
  const body = raw as Record<string, unknown>

  const allowed = new Set<string>(AI_BATCH_PAYLOAD_FIELDS)
  const unknown = Object.keys(body).filter((key) => !allowed.has(key))
  if (unknown.length > 0) {
    // 64 here is the message bound and not `AI_GUARD_METADATA_MAX_CHARS`: this reason reaches an
    // AIException message and no guard payload. Two facts, one numeral, and they retune separately.
    return { ok: false, reason: `payload_unknown_field:${unknown.sort().join(',').slice(0, 64)}` }
  }

  if (body.v !== AI_BATCH_PAYLOAD_VERSION) {
    return { ok: false, reason: 'payload_version_unsupported' }
  }
  if (!isNonEmptyString(body.tenantId)) return { ok: false, reason: 'payload_tenant_invalid' }
  if (!isNonEmptyString(body.submittedAt)) {
    return { ok: false, reason: 'payload_submitted_at_invalid' }
  }
  // X5. THE SAME RULE THE CONTROLLERS USE, and this parser is a surface the panel's
  // four-site widening did not name: a queued payload's `model` reaches an audit row through
  // `auditItemFailure`, and `isNonEmptyString` bounded nothing. The queue is a trust boundary,
  // which is why this function exists at all, so an oversized name arriving here is exactly the
  // case it is for. Found by `check-ai-caller-model-bounded.mjs` on its first run rather than by
  // reading. The length detail is dropped into the payload vocabulary deliberately: these reasons
  // are read by an operator looking at a dead job, not sent to a client.
  if (body.model !== null && callerModelRejection(body.model) !== undefined) {
    return { ok: false, reason: 'payload_model_invalid' }
  }
  if (body.actorHash !== null && !isNonEmptyString(body.actorHash)) {
    return { ok: false, reason: 'payload_actor_invalid' }
  }
  if (!Array.isArray(body.items) || body.items.length === 0) {
    // An empty batch is refused rather than completed with nothing. It can only
    // arrive from a hand-edited key or a build that stopped bounding its submit,
    // and "completed, zero documents" is a green job that did nothing.
    return { ok: false, reason: 'payload_items_invalid' }
  }
  // Deliberately NOT bounded against `maxDocuments` here. That is a submit-time
  // admission bound and it is host config, which is free to shrink while a legally
  // submitted batch sits in the queue; refusing the queued work then would strand a
  // job whose money is already held. The size that matters at this end is the one
  // above: non-empty, and every element well formed.

  const items: AiBatchJobItem[] = []
  for (const [index, entry] of body.items.entries()) {
    const item = parseBatchItem(entry, body.tenantId)
    if (!item.ok) return { ok: false, reason: `${item.reason}:${index}` }
    items.push(item.item)
  }

  return {
    ok: true,
    payload: {
      v: AI_BATCH_PAYLOAD_VERSION,
      tenantId: body.tenantId,
      items,
      model: body.model as string | null,
      actorHash: body.actorHash as string | null,
      submittedAt: body.submittedAt,
    },
  }
}

function parseBatchItem(
  raw: unknown,
  tenantId: string
): { ok: true; item: AiBatchJobItem } | { ok: false; reason: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: 'item_not_object' }
  }
  const item = raw as Record<string, unknown>

  const allowed = new Set<string>(AI_BATCH_ITEM_FIELDS)
  const unknown = Object.keys(item).filter((key) => !allowed.has(key))
  if (unknown.length > 0) {
    return { ok: false, reason: `item_unknown_field:${unknown.sort().join(',').slice(0, 32)}` }
  }

  if (!isNonEmptyString(item.source)) return { ok: false, reason: 'item_source_invalid' }
  if (!isNonEmptyString(item.sourceUrl)) return { ok: false, reason: 'item_source_url_invalid' }
  if (typeof item.metadata !== 'object' || item.metadata === null || Array.isArray(item.metadata)) {
    return { ok: false, reason: 'item_metadata_invalid' }
  }
  // The reservation must be a reservation, which is sol's `parseQuotaReservation`, and it must
  // name the SAME tenant the payload does, which is this package's rule: a mismatched pair is
  // either a bug or somebody editing keys, and either way this item must not settle one tenant's
  // budget for another tenant's work. Both arrive through the shared reader rather than a second
  // copy, and what the reader returns is the value the item carries from here on.
  const tokenReservation = carriedReservation(item.tokenReservation, tenantId)
  if (tokenReservation === undefined) {
    return { ok: false, reason: 'item_token_reservation_invalid' }
  }
  let costReservation: QuotaReservation | null = null
  if (item.costReservation !== null && item.costReservation !== undefined) {
    costReservation = carriedReservation(item.costReservation, tenantId) ?? null
    if (costReservation === null) {
      return { ok: false, reason: 'item_cost_reservation_invalid' }
    }
  }

  return {
    ok: true,
    item: {
      source: item.source,
      sourceUrl: item.sourceUrl,
      metadata: item.metadata as Record<string, unknown>,
      tokenReservation,
      costReservation,
    },
  }
}

/** How one item of a finished batch ended. The three partition the batch's `total` exactly. */
export type BatchItemOutcome = 'completed' | 'failed' | 'skipped'

/**
 * One item's line in the report. Identified by INDEX, never by its URL.
 *
 * The client that submitted the batch already has the list, so echoing the URLs
 * back adds nothing; and the status route is readable by anyone holding a job id,
 * which would make it a URL enumerator. Same reasoning that drops the row `ids`
 * from the single ingest's status.
 */
export interface BatchItemReport {
  /**
   * Which document this row is about, or `null` where it cannot be identified.
   *
   * N8 moves this from `number` to `ReportedCount | null`, which is a response-contract change on
   * `GET /ai/embed/jobs/:id` and is named as one rather than counted as a fix. Today a corrupt item
   * reports `-1`, which no client is documented to expect either; what matters is that it must not
   * become a branded count, because a non-negative count would turn an unidentifiable item into a
   * real item 0 and collide with the real item 0 in the list a client uses to know which of its
   * fifty documents to resubmit.
   */
  readonly index: ReportedCount | null
  readonly outcome: BatchItemOutcome
  /** An error CODE, never a message: a raw message can carry a URL or a host name. */
  readonly reason: string | null
  readonly inserted: ReportedCount
}

/** What a finished batch stores as its return value, and what the status route reports. */
export interface AiBatchJobResult {
  readonly total: number
  readonly completed: number
  readonly failed: number
  readonly skipped: number
  /** Chunks embedded across the batch, so a client reading only the shared fields still gets a total. */
  readonly count: number
  /** Rows newly stored across the batch (excludes idempotent dedup hits). */
  readonly inserted: number
  readonly model: string
  readonly dimension: number
  readonly items: readonly BatchItemReport[]
}

/** The in-flight counts a running batch publishes. Counts only: a progress value is telemetry and carries no content. */
export interface BatchProgress {
  readonly total: ReportedCount
  readonly completed: ReportedCount
  readonly failed: ReportedCount
  readonly skipped: ReportedCount
}

/**
 * The error codes that stop a batch instead of failing one item.
 *
 * The rule, and it is a rule rather than a list somebody grew: a failure about
 * the resources the WHOLE batch shares stops it; a failure about THIS document
 * does not. Everything here is shared — the provider's health circuit, the
 * tenant's budget, the quota rail, the vector store, the audit chain, the
 * tenancy scope — and continuing would spend the remaining items on a wall they
 * are all going to hit.
 *
 * The default for anything NOT listed is to fail one item and keep going, which
 * is the direction that needs defending. A batch is a list the caller composed,
 * and its ordinary failure is one unreachable URL in fifty; defaulting the other
 * way would abandon forty-nine good documents over a typo. The risk that
 * argues for the opposite default — hammering a sick dependency fifty times —
 * is already answered above it: a genuinely sick provider opens the circuit, and
 * `provider_circuit_open` is in this set, so the first item to meet it stops the
 * batch whether or not anybody thought to classify the error underneath.
 */
const BATCH_STOP_CODES: ReadonlySet<string> = new Set<AIErrorCode>([
  'provider_circuit_open',
  'over_budget',
  'cost_cap_exceeded',
  'rate_limit_unavailable',
  'rate_limited',
  'embedding_quota_exhausted',
  'residency_denied',
  'tenant_scope_mismatch',
  'audit_write_failed',
  'vector_store_unavailable',
  'dimension_mismatch',
  'request_aborted',
])

/** Whether a per-item failure with this code should stop the rest of the batch. */
export function batchStopsOn(code: string | null): boolean {
  return code !== null && BATCH_STOP_CODES.has(code)
}

/** Fold the per-item reports into the batch's result. The one place the counts are derived. */
export function summarizeBatch(
  items: readonly BatchItemReport[],
  totals: { count: number; inserted: number; model: string; dimension: number }
): AiBatchJobResult {
  // N8. Every count here mints through the one narrowing, including the four that are integers by
  // construction: the brand is about PROVENANCE, so a fifth count added next month cannot be filled
  // from `totals.<field>` directly, which is how the loose spelling spread in the first place.
  return {
    total: countOf(items.length),
    completed: countOf(items.filter((item) => item.outcome === 'completed').length),
    failed: countOf(items.filter((item) => item.outcome === 'failed').length),
    skipped: countOf(items.filter((item) => item.outcome === 'skipped').length),
    count: countOf(totals.count),
    inserted: countOf(totals.inserted),
    model: totals.model,
    dimension: countOf(totals.dimension),
    items,
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}
