import {
  AI_INGESTION_JOB_ID_MAX_LENGTH,
  AI_INGESTION_PAYLOAD_FIELDS,
  AI_INGESTION_PAYLOAD_VERSION,
} from '../constants.js'
import type { AIIngestionConfig } from '../define_config.js'
// Type-only, like the cost gate's: a VALUE import of the core `/services` barrel
// eagerly loads `@adonisjs/redis`, which throws in a bare unit runner.
import type { QuotaReservation } from '@adonisjs-lasagna/saas-tenancy/services'

/**
 * The async-ingestion offload, as pure decision + payload logic.
 *
 * ## What moves, and what deliberately does not
 *
 * Three operations in this package look long-running. Two are commands, and a
 * command that takes five minutes is behaving correctly: `tenant:ai:purge` is a
 * batched delete under a statement timeout, and the audit export/archive pair
 * already stream with `await drain()` backpressure. Neither has a client holding
 * a socket open, so neither has a deadline to move.
 *
 * The one that does is `POST /ai/embed` carrying a `sourceUrl`: inside a request
 * it performs a network fetch of an arbitrary document, embeds it remotely, and
 * writes rows. That is the whole scope.
 *
 * ## Why an inline batch does not move with it
 *
 * The design this wave was written against also listed "a large inline batch"
 * as offloadable. It is not, and the reason is the same rule that makes the
 * offload safe at all: the job payload carries no document text. An inline
 * batch's chunks exist only in the request body, so offloading them would mean
 * putting them in Redis, which is exactly the unmanaged copy of every ingested
 * document the payload rule exists to prevent. There is no third place to put
 * them without a staging table, a migration and a lifecycle for abandoned rows,
 * all of which are outside this wave.
 *
 * So the rule is `sourceUrl` present, and a request that carries BOTH a
 * `sourceUrl` and inline `input` while the offload is enabled is refused rather
 * than silently half-ingested. Refusing is the only honest option: embedding the
 * inline half now and the document later would give one request two outcomes and
 * two audit rows, and dropping the inline half would lose caller data without
 * saying so.
 */

/** The resolved offload settings. `enabled: false` is the default and is inert. */
export interface IngestionOffloadSettings {
  readonly enabled: boolean
}

/** Fold `config.ai.embedding.ingestion` into resolved settings. Absent means inert. */
export function resolveIngestionOffload(
  ingestion: AIIngestionConfig | undefined
): IngestionOffloadSettings {
  return { enabled: ingestion?.enabled === true }
}

/** What the decision needs from a validated embed request. */
export interface OffloadCandidate {
  readonly input: readonly string[]
  readonly sourceUrl?: string | undefined
}

/**
 * Whether this request runs on the queue instead of in the request. False for
 * every request when the offload is off, which is what makes the default path
 * byte-for-byte what it was.
 */
export function shouldOffload(
  request: OffloadCandidate,
  settings: IngestionOffloadSettings
): boolean {
  return settings.enabled && typeof request.sourceUrl === 'string' && request.sourceUrl.length > 0
}

/**
 * Whether an offloaded request also carries inline chunks, which is the refused
 * combination described above. Separate from {@link shouldOffload} so the
 * controller can refuse with a message that names the real conflict rather than
 * silently choosing one half.
 */
export function offloadConflictsWithInlineInput(
  request: OffloadCandidate,
  settings: IngestionOffloadSettings
): boolean {
  return shouldOffload(request, settings) && request.input.length > 0
}

/**
 * The queued work item. Every field is here because the job cannot re-derive it;
 * nothing is here that the job could fetch, re-resolve, or recompute. See
 * {@link AI_INGESTION_PAYLOAD_FIELDS} for why `input` and a resolved address are
 * both absent.
 */
export interface AiIngestionJobPayload {
  readonly v: number
  readonly tenantId: string
  /** The provenance root, and the rollback-by-source unit. */
  readonly source: string
  /** Re-fetched inside the job, through the same IP-pinned fetch, never carried resolved. */
  readonly sourceUrl: string
  /** Host-supplied, already bounded by `maxMetadataBytes` at submit. */
  readonly metadata: Record<string, unknown>
  readonly model: string | null
  /** SHA-256 of the principal, never the raw id (the same value the audit row carries). */
  readonly actorHash: string | null
  /** The `aiTokens` hold placed at submit; the job settles and releases it. */
  readonly tokenReservation: QuotaReservation
  /** The currency hold, or null when the cost governor is not configured. */
  readonly costReservation: QuotaReservation | null
  readonly submittedAt: string
}

/** Build the payload. The one construction site, so the closed field set has one author. */
export function buildIngestionJobPayload(input: {
  tenantId: string
  source: string
  sourceUrl: string
  metadata: Record<string, unknown>
  model: string | null
  actorHash: string | null
  tokenReservation: QuotaReservation
  costReservation: QuotaReservation | null
  submittedAt: string
}): AiIngestionJobPayload {
  return {
    v: AI_INGESTION_PAYLOAD_VERSION,
    tenantId: input.tenantId,
    source: input.source,
    sourceUrl: input.sourceUrl,
    metadata: input.metadata,
    model: input.model,
    actorHash: input.actorHash,
    tokenReservation: input.tokenReservation,
    costReservation: input.costReservation,
    submittedAt: input.submittedAt,
  }
}

/** Why a payload was refused. Returned rather than thrown so the caller owns the error class. */
export type PayloadRejection = { readonly ok: false; readonly reason: string }
export type PayloadAcceptance = { readonly ok: true; readonly payload: AiIngestionJobPayload }

/**
 * Parse an untrusted payload off the queue, fail-closed.
 *
 * A worker reads whatever is in Redis, and "whatever is in Redis" includes a
 * payload written by a different build, a hand-edited key, and a partially
 * migrated rolling deploy. Every field is checked, and an UNKNOWN key is a
 * refusal rather than an ignored extra: an ignored extra is how a text-bearing
 * field would arrive one day and be tolerated.
 */
export function parseIngestionJobPayload(raw: unknown): PayloadAcceptance | PayloadRejection {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, reason: 'payload_not_object' }
  }
  const body = raw as Record<string, unknown>

  const allowed = new Set<string>(AI_INGESTION_PAYLOAD_FIELDS)
  const unknown = Object.keys(body).filter((key) => !allowed.has(key))
  if (unknown.length > 0) {
    return { ok: false, reason: `payload_unknown_field:${unknown.sort().join(',').slice(0, 64)}` }
  }

  if (body.v !== AI_INGESTION_PAYLOAD_VERSION) {
    return { ok: false, reason: 'payload_version_unsupported' }
  }
  if (!isNonEmptyString(body.tenantId)) return { ok: false, reason: 'payload_tenant_invalid' }
  if (!isNonEmptyString(body.source)) return { ok: false, reason: 'payload_source_invalid' }
  if (!isNonEmptyString(body.sourceUrl)) return { ok: false, reason: 'payload_source_url_invalid' }
  if (!isNonEmptyString(body.submittedAt))
    return { ok: false, reason: 'payload_submitted_at_invalid' }
  if (body.model !== null && !isNonEmptyString(body.model)) {
    return { ok: false, reason: 'payload_model_invalid' }
  }
  if (body.actorHash !== null && !isNonEmptyString(body.actorHash)) {
    return { ok: false, reason: 'payload_actor_invalid' }
  }
  if (typeof body.metadata !== 'object' || body.metadata === null || Array.isArray(body.metadata)) {
    return { ok: false, reason: 'payload_metadata_invalid' }
  }
  if (!isCarriedReservation(body.tokenReservation, body.tenantId)) {
    return { ok: false, reason: 'payload_token_reservation_invalid' }
  }
  if (body.costReservation !== null && !isCarriedReservation(body.costReservation, body.tenantId)) {
    return { ok: false, reason: 'payload_cost_reservation_invalid' }
  }

  return {
    ok: true,
    payload: {
      v: AI_INGESTION_PAYLOAD_VERSION,
      tenantId: body.tenantId,
      source: body.source,
      sourceUrl: body.sourceUrl,
      metadata: body.metadata as Record<string, unknown>,
      model: body.model as string | null,
      actorHash: body.actorHash as string | null,
      tokenReservation: body.tokenReservation as QuotaReservation,
      costReservation: (body.costReservation ?? null) as QuotaReservation | null,
      submittedAt: body.submittedAt,
    },
  }
}

/**
 * A reservation carried across the queue boundary must name the SAME tenant the
 * payload does. Exported because the batch parser checks the same rule per item,
 * and a second copy of it would be a rule with two authors. It is plain data by the time it reaches Redis, so a mismatched
 * pair is either a bug or someone editing keys; either way the job must not
 * settle one tenant's budget for another tenant's work.
 */
export function isCarriedReservation(value: unknown, tenantId: unknown): boolean {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    isNonEmptyString(v.id) &&
    isNonEmptyString(v.quota) &&
    v.tenantId === tenantId &&
    typeof v.worstCase === 'number' &&
    Number.isFinite(v.worstCase)
  )
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/**
 * Whether a job id is well formed, checked BEFORE it reaches Redis. The ids this
 * package mints are UUIDs, so anything else is a probe rather than a lookup and
 * is answered as a plain not-found without a round trip.
 */
export function isValidIngestionJobId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= AI_INGESTION_JOB_ID_MAX_LENGTH &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
}

/** The client-visible lifecycle of a submitted ingest. */
export type IngestionJobState = 'queued' | 'running' | 'completed' | 'failed' | 'unknown'

/**
 * Map a BullMQ state name onto the small vocabulary above.
 *
 * The vocabulary is deliberately smaller than BullMQ's. `waiting`, `delayed`,
 * `waiting-children` and `prioritized` are all "we have it, it has not started",
 * which is the only distinction a client can act on, and exporting the backend's
 * own state names would make the queue implementation part of the HTTP contract.
 */
export function mapIngestionJobState(bullState: string | undefined): IngestionJobState {
  switch (bullState) {
    case 'completed':
      return 'completed'
    case 'failed':
      return 'failed'
    case 'active':
      return 'running'
    case 'waiting':
    case 'waiting-children':
    case 'delayed':
    case 'prioritized':
    case 'paused':
      return 'queued'
    default:
      return 'unknown'
  }
}
