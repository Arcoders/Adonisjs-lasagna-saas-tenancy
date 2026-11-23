import {
  AI_INGESTION_JOB_ID_MAX_LENGTH,
  AI_INGESTION_PAYLOAD_FIELDS,
  AI_QUEUE_PAYLOAD_MAX_BYTES,
  AI_INGESTION_PAYLOAD_VERSION,
} from '../config/constants.js'
import type { AIIngestionConfig } from '../config/define_config.js'
// A VALUE import from sol's `/metering`, and the comment this replaces is why it is now safe.
// It said a value import of the old core's `/services` barrel eagerly loaded `@adonisjs/redis`
// through a top-level `app.booted` and threw in a bare unit runner, which is the measured reason
// this package hand-rolled its own validator. `/metering` imports nothing of the sort, which is
// MTR-02's stated reason for the entry, so the parser comes from there instead.
import { parseQuotaReservation } from '@adonisjs-lasagna/sol/metering'
import type { QuotaReservation } from '@adonisjs-lasagna/sol/metering'
import { callerModelRejection } from '../audit/caller_bounds.js'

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

  const allowed = new Set<string>(AI_INGESTION_PAYLOAD_FIELDS)
  const unknown = Object.keys(body).filter((key) => !allowed.has(key))
  if (unknown.length > 0) {
    // 64 here is the message bound and not `AI_GUARD_METADATA_MAX_CHARS`: this reason reaches an
    // AIException message and no guard payload. Two facts, one numeral, and they retune separately.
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
  if (typeof body.metadata !== 'object' || body.metadata === null || Array.isArray(body.metadata)) {
    return { ok: false, reason: 'payload_metadata_invalid' }
  }
  // The parsed values are what the payload carries from here on, which is MTR-02 removing two
  // casts rather than one check. `isCarriedReservation` answered a boolean, so the reservation
  // reached the payload below through `as QuotaReservation`, and an assertion does not check the
  // shape it asserts: the validator read four fields of seven and the cast vouched for all of them.
  const tokenReservation = carriedReservation(body.tokenReservation, body.tenantId)
  if (tokenReservation === undefined) {
    return { ok: false, reason: 'payload_token_reservation_invalid' }
  }
  let costReservation: QuotaReservation | null = null
  if (body.costReservation !== null && body.costReservation !== undefined) {
    costReservation = carriedReservation(body.costReservation, body.tenantId) ?? null
    if (costReservation === null) {
      return { ok: false, reason: 'payload_cost_reservation_invalid' }
    }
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
      tokenReservation,
      costReservation,
      submittedAt: body.submittedAt,
    },
  }
}

/**
 * A reservation carried across the queue boundary, read by the kernel and then checked against the
 * tenant the payload names.
 *
 * ## The two rules have two owners now, and that is MTR-02
 *
 * "Is this a reservation" is sol's question, and `parseQuotaReservation` is its one answer, in the
 * package that owns the type. "Does it name MY tenant" is this package's, because it is a rule
 * about the payload and not about the reservation: a reservation is plain data by the time it
 * reaches Redis, so a mismatched pair is either a bug or somebody editing keys, and either way the
 * job must not settle one tenant's budget for another tenant's work.
 *
 * ## What this function used to be, and the defect is worth keeping written down
 *
 * It was `isCarriedReservation`, a hand-rolled shape check answering a boolean, and
 * `14-metering.md` section 2 names it as the cost of a TypeScript interface emitting no runtime
 * validator. It was wrong in BOTH directions at once. It required a non-empty `id`, so it REJECTED
 * the documented inert handle, and a tenant with no limit for a quota had its valid job refused at
 * this boundary. And it read four fields of seven, never `day`, `ttl` or `op`, which are exactly
 * the three the key builders and the TTL arithmetic use, so it ACCEPTED a reservation that settles
 * nothing. Both follow from having to guess the shape.
 *
 * It returns the parsed value rather than a boolean, which is what lets the two call sites stop
 * asserting: a cast cannot be wrong about a value that was never cast.
 */
export function carriedReservation(
  value: unknown,
  tenantId: unknown
): QuotaReservation | undefined {
  const parsed = parseQuotaReservation(value)
  if (parsed === undefined) return undefined
  return parsed.tenantId === tenantId ? parsed : undefined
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
