/**
 * Package-level defaults for the AI satellite. Everything the streaming spine
 * treats as tunable lives here as a named constant with a sane default, so no
 * value is inlined at a call site and a host can override it through
 * `config.ai`. Provider-specific defaults (base URLs, models, the Anthropic
 * version header) live next to their providers, not here.
 */

// A type-only import: erased at build, so this module never value-imports the
// eager core `/services` barrel.
import type { FailurePolicy } from '@adonisjs-lasagna/saas-tenancy/services'

/** The built-in provider selected when a tenant does not choose one. */
export const DEFAULT_AI_PROVIDER = 'claude'

/**
 * SSE heartbeat interval. A comment frame is written this often to hold the
 * connection open and surface a dead socket fast. It must stay below any
 * upstream proxy idle timeout (nginx / ALB around 60s, Cloudflare around 100s);
 * see the production checklist. Tunable via `config.ai.heartbeatMs`.
 */
export const DEFAULT_HEARTBEAT_MS = 15_000

/**
 * Default per-request output token cap when neither the request nor
 * `config.ai.maxTokens` names one. Becomes the quota reservation's worst case,
 * so it is deliberately conservative. Tunable via `config.ai.maxTokens`.
 */
export const DEFAULT_AI_MAX_TOKENS = 1024

/**
 * Default replay window for a completed response under its `Idempotency-Key`.
 * Short on purpose: the cache absorbs client retries, it is not a response
 * store. Tunable via `config.ai.idempotencyTtlMs`.
 */
export const DEFAULT_AI_IDEMPOTENCY_TTL_MS = 60_000

/**
 * Default bound on one request's combined message content length, in
 * characters. Rejected with a 400 before any reservation or provider call.
 * Tunable via `config.ai.maxPromptChars`.
 */
export const DEFAULT_AI_MAX_PROMPT_CHARS = 32_000

/**
 * Hard cap on the bytes of one cached idempotent response. A completed stream
 * over the cap simply is not cached (the stream itself is never aborted for
 * cache reasons). Not host-tunable: the cap protects the shared cache backend.
 */
export const AI_IDEMPOTENCY_MAX_BYTES = 262_144

/**
 * The FIXED part of what a hold's envelope costs: the outer `CachedAiResponse` keys,
 * the inner `{schema, value, attempts}` wrapper, the operation MAC, and the schema
 * name. Generous, because it is a rounding allowance and not a measurement.
 */
export const AI_HOLD_ENVELOPE_HEADROOM_BYTES = 4_096

/**
 * The MULTIPLICATIVE part, which the first version of this bound left out and which is
 * the part that actually decides whether an answer fits.
 *
 * The inner object is embedded in the outer envelope as a JSON *string*, so
 * `JSON.stringify` escapes every quote it contains — and a serialized JSON document is
 * mostly quotes. On top of that the cap is on BYTES and the limit is on CHARACTERS, so
 * any non-ASCII text costs two or three bytes per character before escaping is counted
 * at all.
 * A flat allowance cannot express either, and a flat 4 KB blessed the exact
 * configuration the validator's own error message recommends: ~258_000 characters of
 * ordinary `{"key":"value"}` JSON serializes past the cap and is refused with
 * `held_answer_too_large` on every document, after the provider has been paid.
 *
 * Three, and it is derived rather than picked. `maxOutputChars` counts JS characters,
 * which are UTF-16 code units, and the most UTF-8 bytes one of those can cost is
 * three. Astral characters look like the exception and are not: they cost four bytes
 * but occupy TWO code units, so they are two bytes per character and cheaper than CJK.
 * Escaping does not beat it either, since the two escapes `JSON.stringify` emits for
 * ordinary text — `\"` and `\\` — are two bytes each.
 *
 * The previous factor was two, chosen as "full escaping, or accented Latin", and the
 * gap it left was not exotic: every CJK character is exactly three bytes. A host
 * extracting Japanese or Chinese documents was blessed at boot with a ceiling that
 * produced `held_answer_too_large` on every single document, fatally, after paying the
 * provider — the same failure the divisive bound was introduced to stop, for a share of
 * the world's documents that is not a corner case. Arabic and accented Latin are two
 * bytes and were always covered, which is part of why it read as safe.
 *
 * What it still does NOT cover is a document dense in CONTROL characters, which escape
 * to `\u00XX` at six bytes each. That is pathological rather than regional — a model
 * would have to emit them into an extracted value — and pricing for it would cut the
 * usable ceiling to a seventh. That residue is why the runtime refusal stays, and
 * stays fatal.
 */
export const AI_HOLD_ENVELOPE_BYTES_PER_CHAR = 3

/**
 * Hard bound on the `Idempotency-Key` header length. A longer (or empty, or
 * non-printable) key is a malformed request, rejected with a 400. Not
 * host-tunable: the bound protects the key-derivation input.
 */
export const AI_IDEMPOTENCY_KEY_MAX_LENGTH = 200

/**
 * The quota key the chat gateway reserves against. Colon-free camelCase like
 * the kernel's plan quota names (`apiCallsPerDay`); hosts wire the per-plan
 * budget and the operator ceiling under this name in `config.plans`.
 */
export const AI_TOKENS_QUOTA = 'aiTokens'

/**
 * Hard per-fragment size bound for the interim output gate (the byte-cap slice
 * of the output bound; semantic output validation is a retrieval-layer concern).
 * A single fragment over the bound aborts the stream as `fragment_rejected`
 * without writing the bytes.
 */
export const AI_FRAGMENT_MAX_CHARS = 16_384

/**
 * Per-tenant counter of chat output fragments a host `config.ai.redactOutput`
 * hook changed or aborted. Content-free (a count, never the text): it makes the
 * host's optional output-redaction policy observable. Redaction is host-owned
 * defense-in-depth, never the isolation control (tenant isolation and the output
 * bound remain the guarantee).
 */
export const AI_OUTPUT_REDACTED_METRIC = 'ai_output_redacted'

// --- Output inspection ---
// The output gate is stateless per fragment, so a pattern split across two
// fragments is invisible to any inspector, host or built-in. The window below
// carries a bounded tail of ALREADY-EMITTED text into the next fragment so the
// inspector sees across the seam. The tail is never persisted, never logged and
// never a span attribute.

/**
 * How many characters of already-emitted output the inspection window carries
 * into the next fragment. 256 fits the things worth catching across a seam: a
 * JWT segment, a PEM header, a PAN written with separators. The re-scan cost is
 * O(overlap) per fragment rather than O(stream), so raising it raises the cost
 * linearly and the guarantee not at all past the longest pattern. Tunable via
 * `config.ai.outputDlp.overlapChars`.
 */
export const DEFAULT_AI_OUTPUT_OVERLAP_CHARS = 256

/**
 * Ceiling on `config.ai.outputDlp.overlapChars`. The retained tail is
 * post-redaction text held in process memory for the life of one stream, so it
 * is bounded by mechanism rather than by a host's judgement.
 */
export const MAX_AI_OUTPUT_OVERLAP_CHARS = 4_096

/**
 * What a masked match is replaced with. Fixed and detector-free on purpose: the
 * client learns that something was withheld, not which rule fired. The operator
 * learns which one from the per-detector counters, which is where that question
 * belongs.
 */
export const AI_DLP_MASK = '[redacted]'

/**
 * The built-in output detectors, a closed vocabulary.
 *
 * The inclusion rule, not the list, is the thing to hold onto: a detector ships
 * built-in only if a match is decidable by a checksum or a structural parse, so
 * its false-positive rate is a property of the pattern rather than of the
 * corpus. Names, addresses, dates of birth and "PHI" are not decidable that way
 * and are deliberately absent; they stay the host's through
 * `config.ai.redactOutput`, where the host can measure them against its own
 * corpus. A vendor prefix like `sk-` is excluded for the same reason: no
 * checksum, so whether it is a secret or a word depends on the text around it.
 */
export const AI_DLP_DETECTORS = [
  /** 13-19 digits, separators stripped, Luhn checksum passes. */
  'pan-luhn',
  /** Country + check digits, rearranged and letter-folded, mod-97 === 1. */
  'iban-mod97',
  /** A `-----BEGIN … PRIVATE KEY-----` structural block. */
  'private-key-block',
  /** Three base64url segments whose header and payload decode to JSON objects. */
  'jwt',
  /** AKIA/ASIA/AGPA/AIDA plus 16 uppercase alphanumerics, at a fixed length. */
  'aws-access-key-id',
] as const

export type AiDlpDetector = (typeof AI_DLP_DETECTORS)[number]

/**
 * What a match does. `'block'` is the default because a stream that stopped is
 * a thing an operator notices; `'observe'` is the documented rollout mode, so
 * the false-positive rate can be measured on a real corpus before anything is
 * enforced.
 */
export const AI_DLP_ACTIONS = ['mask', 'block', 'observe'] as const

export type AiDlpAction = (typeof AI_DLP_ACTIONS)[number]

/** The action a detector match takes when `config.ai.outputDlp.onMatch` is unset. */
export const DEFAULT_AI_DLP_ACTION: AiDlpAction = 'block'

/**
 * Per-tenant counter names, one per detector, written out rather than built by
 * interpolation: a metric name assembled at runtime is a metric family per input
 * value (invariant I11). Content-free, like every counter in this package: how
 * many spans a detector matched, never the text it matched.
 */
export const AI_OUTPUT_DLP_METRICS = {
  'pan-luhn': 'ai_output_dlp_pan_luhn',
  'iban-mod97': 'ai_output_dlp_iban_mod97',
  'private-key-block': 'ai_output_dlp_private_key_block',
  'jwt': 'ai_output_dlp_jwt',
  'aws-access-key-id': 'ai_output_dlp_aws_access_key_id',
} as const satisfies Record<AiDlpDetector, string>

/**
 * Max characters of the `sources` provenance frame's JSON payload. Entries are
 * dropped from the end until the frame fits and the payload says so, so the
 * frame is bounded by construction rather than by trusting that a retrieval
 * returned few enough matches with short enough source keys.
 */
export const AI_SOURCES_FRAME_MAX_CHARS = 4_096

/** How many characters of a chunk's content hash the provenance frame carries. Enough to identify a chunk, not the whole digest. */
export const AI_SOURCES_HASH_CHARS = 16

// --- Injection defense ---
// The structural boundary (fence/delimiter neutralization + role separation) is
// made OBSERVABLE, and a pluggable `InjectionClassifier` host seam runs on INPUT.
// The metric names below are fixed, content-free per-tenant counters, never inlined.

/**
 * Per-tenant counter of retrieved-document / tool-result fence-token forgeries the
 * structural boundary NEUTRALIZED (LLM01). Content-free (a count,
 * never the token or the document): it makes the already-closed structural defense
 * observable so an operator can watch a corpus probing for a fence breakout by its
 * rate. Mirrors {@link AI_OUTPUT_REDACTED_METRIC}: a dedicated counter beside the
 * shared `ai_guard_rejections` bridge, because a neutralize-and-observe signal is
 * not a rejection and must not inflate the reject counter.
 */
export const AI_INJECTION_STRUCTURAL_METRIC = 'ai_injection_structural'

/**
 * Per-tenant counter of requests a host `config.ai.injection.classifier` BLOCKED.
 * Content-free: it makes the optional semantic detector's block rate
 * observable so false positives are the operator's tuning signal, never the text.
 */
export const AI_INJECTION_DETECTED_METRIC = 'ai_injection_detected'

/**
 * Per-tenant counter of times a host injection classifier itself failed (threw or
 * returned a malformed verdict). The classifier is NOT the isolation boundary
 * (structural role separation plus a tenant-pure context is), so its error is fail-OPEN by default and
 * this counter is how that accepted degradation stays visible; a host that sets
 * `onError: 'closed'` couples availability to the detector knowingly.
 */
export const AI_INJECTION_DETECTOR_ERROR_METRIC = 'ai_injection_detector_error'

/**
 * The per-tenant embeddings table backing the vector store. A fixed module
 * constant, never a `tenant_<id>`-interpolated name: the row lives in whatever
 * schema/database the active isolation driver reports via `tableLocation(tenant)`,
 * and the bare table name resolves there through the tenant connection's
 * search_path. Used in both the migration DDL and the vector store's
 * parameterized raw SQL.
 */
export const AI_EMBEDDINGS_TABLE = 'ai_embeddings'

/**
 * The column carrying each embedding row's tenant binding, and the CHECK
 * constraint pinning every row in one physical table to one tenant's binding.
 * The application supplies the binding it believes it is writing for, and
 * Postgres refuses the write when the table it landed in belongs to someone
 * else, so a misrouted connection fails at the database rather than in the same
 * application layer the misrouting bug lives in.
 */
export const AI_EMBEDDING_BINDING_COLUMN = 'tenant_binding'
export const AI_EMBEDDING_BINDING_CONSTRAINT = 'ai_embeddings_tenant_binding'

/**
 * The frozen domain label the tenant binding is derived under. It is part of the
 * digest so the value can never be confused with another SHA-256 of the same
 * tenant id computed elsewhere in this package (the actor hash, the audit
 * principal hash). Changing it re-bases every deployed CHECK constraint at once,
 * so it is a migration, never an edit.
 */
export const AI_EMBEDDING_BINDING_DOMAIN = 'lasagna:ai:embedding-tenant-binding:v1'

/**
 * Default embedding vector dimension when `config.ai.embedding.dimension` is
 * unset. 1536 matches the common OpenAI-compatible small-embedding models. It is
 * baked into the `vector(N)` column at migrate time, so changing it after data
 * exists needs a new migration; pgvector's hnsw index caps N at 2000.
 */
export const DEFAULT_EMBEDDING_DIM = 1536

/**
 * The exhaustion quota bounding how many embedding rows a tenant may store,
 * checked against the per-plan `limits.embeddingCount` (Infinity when unset). A
 * durable gauge counted from the table itself, never a rolling-day `consume`
 * counter (which resets at midnight).
 */
export const EMBEDDING_COUNT_QUOTA = 'embeddingCount'

/** Default per-request worst-case output-token estimate per embedded chunk, reserved against `aiTokens`. */
export const DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK = 512

/** Max pgvector-indexable dimension (hnsw / ivfflat hard limit). Config is validated against it. */
export const MAX_EMBEDDING_DIM = 2000

/**
 * Default cap on the bytes of a document fetched by `sourceUrl` through the
 * SSRF-pinned fetch, before it is embedded. The transfer is streamed and aborted
 * the moment the running byte total crosses this cap (it never buffers the whole
 * body first), so a hostile public host that passes the IP-pin cannot OOM the
 * worker with a multi-GB body. Tunable via `config.ai.embedding.ingestionMaxBytes`.
 */
export const DEFAULT_INGESTION_MAX_BYTES = 1_048_576

/**
 * Default request deadline for a `sourceUrl` document fetch, in ms. A slow or
 * hung upstream (one that passes the SSRF pin but trickles bytes) is aborted at
 * this deadline instead of pinning an ingest worker for the whole client
 * connection. Tunable via `config.ai.embedding.ingestionTimeoutMs`.
 */
export const DEFAULT_INGESTION_TIMEOUT_MS = 10_000

/* ── Async ingestion offload ─────────────────────────────────────────────── */
// The one genuinely long-running request-path operation (a `sourceUrl` ingest:
// network fetch, then a remote embed, then N row writes) can be moved onto the
// tenant's own queue. Default off, and off means today's behavior byte for byte.

/**
 * The BullMQ job name the offloaded ingest is dispatched under, on the TENANT's
 * queue (`config.queue.tenantQueuePrefix + tenantId`). Namespaced like core's
 * `lasagna.InstallTenant` so a host app's own job name cannot collide with it.
 *
 * This package is dispatch-only, exactly as core is: it never spawns a `Worker`.
 * The host's worker matches on this name and hands the job to the exported
 * processor, which is the seam that keeps the job's lifecycle (concurrency,
 * shutdown, retry policy) in the operator's hands.
 */
export const AI_INGESTION_JOB_NAME = 'lasagna.ai.Ingest'

/**
 * The job payload's schema version. Present so a worker running an older build
 * REFUSES a payload it does not understand instead of interpreting it partially:
 * a rolling deploy has both versions live at once, and a half-understood payload
 * would embed the wrong thing against a live reservation.
 */
export const AI_INGESTION_PAYLOAD_VERSION = 1

/**
 * The CLOSED set of keys an ingestion job payload may carry, and the single most
 * load-bearing line in this feature.
 *
 * The queue must never become a copy of every ingested document. `input` is
 * absent on purpose: an inline batch's text exists only in the request, so
 * carrying it would put up to half a megabyte of tenant documents into Redis per
 * job, under a retention nobody configured and a retention policy nobody wrote.
 * The document is re-FETCHED inside the job instead.
 *
 * A resolved IP address is absent for a different and sharper reason. Pinning
 * the address at submit and reusing it in the job would look like an
 * optimization and would be a DNS-rebinding hole: a host that resolves public at
 * submit can resolve to link-local minutes later, and the pin exists precisely
 * to be evaluated at the moment of the fetch. The payload has no field to put
 * one in, so the job cannot inherit a stale resolution even by accident.
 *
 * The parser rejects unknown keys against this list, so adding a field is a
 * deliberate edit here with both of those questions attached.
 */
export const AI_INGESTION_PAYLOAD_FIELDS = [
  'v',
  'tenantId',
  'source',
  'sourceUrl',
  'metadata',
  'model',
  'actorHash',
  'tokenReservation',
  'costReservation',
  'submittedAt',
] as const

/**
 * Bound on a submitted job id, checked before the id ever reaches Redis. The id
 * is a UUID we mint, so this is belt-and-braces on the status route's path
 * segment rather than the real check (the shape match below is).
 */
export const AI_INGESTION_JOB_ID_MAX_LENGTH = 64

/** Per-tenant counters for the offload path. Fixed names, never inlined; content-free. */
export const AI_INGESTION_SUBMITTED_METRIC = 'ai_ingestion_submitted'
export const AI_INGESTION_COMPLETED_METRIC = 'ai_ingestion_job_completed'
export const AI_INGESTION_FAILED_METRIC = 'ai_ingestion_job_failed'

/** Default max characters per input chunk. A longer chunk is a 400 before any cost. Tunable via `config.ai.embedding.maxChunkChars`. */
export const DEFAULT_MAX_CHUNK_CHARS = 8_000

/** Default max chunks per ingest request. Tunable via `config.ai.embedding.maxBatchChunks`. */
export const DEFAULT_MAX_BATCH_CHUNKS = 64

/** Default max serialized bytes of a chunk's `metadata`. Tunable via `config.ai.embedding.maxMetadataBytes`. */
export const DEFAULT_MAX_METADATA_BYTES = 4_096

/** Hard bound on the `source` key length. Not host-tunable. */
export const AI_SOURCE_MAX_CHARS = 512

/** Default number of nearest matches a retrieval returns when a request omits one. Tunable via `config.ai.retrieval.defaultLimit`. */
export const DEFAULT_RETRIEVAL_LIMIT = 8

/** Hard cap on the matches one retrieval request may ask for. Tunable via `config.ai.retrieval.maxLimit`. */
export const MAX_RETRIEVAL_LIMIT = 50

/** Default max characters of a retrieval query. A longer query is a 400 before any cost. Tunable via `config.ai.retrieval.maxQueryChars`. */
export const DEFAULT_MAX_QUERY_CHARS = 4_000

/**
 * Default max retrieved documents folded into one chat context block, one of the
 * output bounds. Retrieved content is untrusted data, so the block is bounded before
 * it enters a prompt. Tunable via `config.ai.retrieval.maxContextItems`.
 */
export const DEFAULT_MAX_CONTEXT_ITEMS = 8

/**
 * Default max characters of the fenced retrieved context block injected into a
 * chat prompt. The block is trimmed (lowest-ranked matches dropped first)
 * so the ASSEMBLED prompt never exceeds `maxPromptChars`. Tunable via
 * `config.ai.retrieval.maxContextChars`.
 */
export const DEFAULT_MAX_CONTEXT_CHARS = 8_000

/**
 * Conversation memory. The Redis key prefix for a session's turn
 * list. The full key is `ai:mem:<tenantId>:<userMac>:<sessionMac>`: the tenant
 * segment scopes a purge, the userMac segment scopes a per-user (GDPR) erasure,
 * and the sessionMac addresses one conversation. Fixed constant, never inlined.
 */
export const AI_MEMORY_KEY_PREFIX = 'ai:mem'

/**
 * The enc_v2 secret class for conversation memory. Maps to its own HKDF context
 * (`ai:conversation-memory:v1`) in the kernel's `SECRET_CLASS`, so a memory blob
 * cannot be decrypted as any other secret class (confused-deputy resistance).
 */
export const AI_MEMORY_SECRET_CLASS = 'aiConversationMemory'

/**
 * Default number of prior exchanges (one user+assistant pair each) replayed into
 * a chat context. Older exchanges are dropped (LTRIM) so the list stays bounded.
 * Tunable via `config.ai.memory.maxTurns`.
 */
export const DEFAULT_MEMORY_MAX_TURNS = 20

/**
 * Default character budget for the replayed memory block. Memory is injected
 * AFTER retrieval with `min(this, maxPromptChars - assembledChars)`, so the
 * assembled prompt never exceeds `maxPromptChars`. Tunable via
 * `config.ai.memory.maxChars`.
 */
export const DEFAULT_MEMORY_MAX_CHARS = 8_000

/**
 * Default sliding TTL for a session's memory, in ms (24h). Refreshed (PEXPIRE)
 * on every append, so an active conversation persists and an abandoned one
 * expires. An APP_KEY rotation bounds unreadable memory to this window. Tunable
 * via `config.ai.memory.ttlMs`.
 */
export const DEFAULT_MEMORY_TTL_MS = 86_400_000

/**
 * The append-only AI audit table. A fixed module constant living in
 * the shared `backoffice` schema, so it survives `tenant:purge-expired` (which
 * drops the tenant schema) and the tenant request role cannot DROP it. Used both
 * in the published migration DDL and the writer's schema-qualified raw SQL, always
 * as `backoffice.ai_audit_logs`.
 */
export const AI_AUDIT_TABLE = 'ai_audit_logs'

/**
 * The action-tool at-most-once ledger. Shares the `backoffice`
 * schema with the audit table for the same reasons, but is deliberately NOT
 * append-only: a claimed row is updated once when its effect settles, so the
 * triggers guarding the audit chain would be wrong on it. The audit row is the
 * evidence that an action happened; this row is the fence that stops it happening
 * twice.
 */
export const AI_ACTION_LEDGER_TABLE = 'ai_action_ledger'

/**
 * Advisory-lock key prefix for the per-tenant audit hash chain. Each `append`
 * takes `pg_advisory_xact_lock(hashtext('ai_audit:'||tenant_id))` so a tenant's
 * `seq`+`checksum` links are serialized (released at commit); different tenants
 * never contend. Mirrors the embeddings-cap lock idiom.
 */
export const AI_AUDIT_LOCK_PREFIX = 'ai_audit:'

/**
 * Per-destination deadline for external audit anchoring. After the
 * canonical row commits, each row is fanned out best-effort to the host's audit
 * destinations (the kernel `AuditLogDestinationRegistry`); a slow or throwing
 * destination is bounded and isolated, never affecting the committed row or the
 * request. Matches the kernel's `DESTINATION_TIMEOUT_MS`.
 */
export const AI_AUDIT_ANCHOR_TIMEOUT_MS = 2_000

// --- Tool / function calling ---
// The tool loop's ceilings. Each DEFAULT_* is `config.ai.tools.*`-overridable and
// clamped to its MAX_* hard cap; a value at a call site is always one of these.

/**
 * Default number of provider rounds one tool loop may run (a round is one model
 * turn plus its tool executions). The loop stops when the model answers without
 * calling a tool, and trips `tool_budget_exhausted` if it is still calling at the
 * ceiling. Tunable via `config.ai.tools.maxRounds`, clamped to {@link MAX_AI_TOOL_ROUNDS}.
 */
export const DEFAULT_AI_MAX_TOOL_ROUNDS = 4

/** Hard ceiling on the tool-loop round count, regardless of config. */
export const MAX_AI_TOOL_ROUNDS = 8

/**
 * Default cap on tool calls executed in a single round. A round that asks for
 * more executes the first N and logs the drop (never a silent cap). Tunable via
 * `config.ai.tools.maxToolsPerRound`, clamped to {@link MAX_TOOLS_PER_ROUND}.
 */
export const DEFAULT_MAX_TOOLS_PER_ROUND = 4

/** Hard ceiling on tool calls per round, regardless of config. */
export const MAX_TOOLS_PER_ROUND = 8

/**
 * Hard cap on total tool calls across all rounds of one request (a second stop
 * beside `maxRounds`). Config may lower it but never raise it above this ceiling.
 */
export const MAX_TOOL_CALLS_PER_REQUEST = 16

/**
 * Default cap on a tenant's TOTAL concurrent in-flight AI streams, evaluated when
 * a tool loop tries to start. A tool-loop request is admitted only
 * while the tenant's live stream count is below this; at or above it the loop is
 * refused pre-commit with a 429 `too_many_concurrent`, so a flood of expensive
 * multi-round loops cannot starve the tenant's connection pool or drain its
 * wallet. The count is a conservative superset: plain chat / embed / retrieve
 * acquire uncapped and count toward it but are never themselves refused. Named
 * for its purpose (bounding tool-loop concurrency) though it gates on total
 * in-flight. Per-process / per-pod, matching the liveness-abort posture. Tunable
 * via `config.ai.tools.maxConcurrentPerTenant`, clamped to
 * {@link MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT}.
 */
export const DEFAULT_MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT = 8

/** Hard ceiling on concurrent tool loops per tenant, regardless of config. */
export const MAX_CONCURRENT_TOOL_LOOPS_PER_TENANT = 32

/**
 * Default per-tool execution deadline in ms. The handler runs under a signal that
 * aborts at this deadline (composed with the request signal), so one slow tool
 * cannot stall the loop past it. Tunable via `config.ai.tools.toolTimeoutMs`,
 * clamped to {@link MAX_TOOL_TIMEOUT_MS}.
 */
export const DEFAULT_TOOL_TIMEOUT_MS = 5_000

/** Hard ceiling on a per-tool timeout, regardless of config. */
export const MAX_TOOL_TIMEOUT_MS = 30_000

/**
 * Default cap on the characters of a fenced tool result re-injected as a
 * `role: 'tool'` turn. A longer result is truncated (never streamed raw), so a
 * hostile or verbose tool cannot blow the prompt budget. Tunable via
 * `config.ai.tools.maxToolResultChars`, clamped to {@link MAX_TOOL_RESULT_CHARS}.
 */
export const DEFAULT_MAX_TOOL_RESULT_CHARS = 4_000

/** Hard ceiling on a tool result's characters, regardless of config. */
export const MAX_TOOL_RESULT_CHARS = 16_000

/**
 * Default cap on the raw `arguments` JSON text of one tool call, enforced BEFORE
 * `JSON.parse` so an adversarial mega-payload is rejected before it is parsed.
 * Tunable via `config.ai.tools.maxToolArgsChars`, clamped to {@link MAX_TOOL_ARGS_CHARS}.
 */
export const DEFAULT_MAX_TOOL_ARGS_CHARS = 8_000

/** Hard ceiling on a tool call's raw argument characters, regardless of config. */
export const MAX_TOOL_ARGS_CHARS = 16_000

/** Hard cap on the number of tools advertised to the model in one request. Not host-tunable. */
export const MAX_TOOL_DEFS = 64

/**
 * The fence tag wrapping a tool result re-injected into the model context. A tool
 * result is untrusted data (it could carry indirect prompt injection), so it is
 * fenced in a `role: 'tool'` turn and any occurrence of this token inside the
 * result is neutralized, exactly like the retrieved-context fence. Fixed constant,
 * never inlined.
 */
export const AI_TOOL_FENCE_TAG = 'tool_result'

/**
 * Per-tenant integer metric names for tool calling, emitted best-effort
 * through the executor's / loop's `emitMetric` seam (never on the reject path). Guard
 * trips already bridge `ai_guard_rejections`; these give per-outcome and latency
 * visibility. Fixed names, never inlined.
 */
export const AI_TOOL_CALLS_METRIC = 'ai_tool_calls'
export const AI_TOOL_ERRORS_METRIC = 'ai_tool_errors'
export const AI_TOOL_DENIALS_METRIC = 'ai_tool_denied'
export const AI_TOOL_BUDGET_EXHAUSTED_METRIC = 'ai_tool_budget_exhausted'
export const AI_TOOL_LATENCY_METRIC = 'ai_tool_latency_ms'

/**
 * How long a minted action-tool confirmation stays spendable.
 * Short on purpose: the token is a bearer capability for one mutation, and it
 * cannot be revoked, so its lifetime IS its revocation. Long enough for a human to
 * read a prompt and decide, not long enough to be worth capturing from a log.
 */
export const TOOL_CONFIRMATION_TTL_MS = 300_000

/**
 * How long the action ledger remembers that one confirmation already fired.
 *
 * MUST be >= {@link TOOL_CONFIRMATION_TTL_MS}: the record has to outlive the token
 * that could re-present it, or a replay arriving late finds no record and fires the
 * effect a second time. An architectural spec pins the relationship, because it is
 * exactly the kind of constraint that rots silently when someone tunes one number.
 *
 * One TTL, deliberately, with no in-flight/settled split: a shorter in-flight window
 * would reopen an at-least-once gap on the settle-failure path the ledger exists to
 * close.
 */
export const TOOL_ACTION_LEDGER_TTL_MS = 900_000

/**
 * Slack between the confirmation token's life and the life of the answer held for it.
 *
 * The hold is written strictly AFTER the token is minted, so even at parity the stored
 * bytes already outlive the token by the width of that gap. The margin buys the rest:
 * clock skew between the process that mints and the store that expires, and a slow
 * write on a loaded Redis. Small on purpose, because every millisecond here is a
 * millisecond longer that an extracted document sits in a cache.
 */
export const AI_REVIEW_HOLD_TTL_MARGIN_MS = 60_000

/**
 * How long an answer held for human review stays collectable.
 *
 * DERIVED, not written down, and that is the point. Before this existed the hold was
 * parked at the idempotency service's own TTL, which defaults to 60 seconds while the
 * challenge advertises {@link TOOL_CONFIRMATION_TTL_MS} of 300, so any person who took
 * longer than a minute to read a summary and agree got a fatal "submit the document
 * again" for an extraction that was already paid for. The house had already learned
 * this lesson one door over ({@link TOOL_ACTION_LEDGER_TTL_MS}) and pinned it with an
 * architectural spec over two independent numbers; deriving is strictly stronger,
 * because there are no longer two numbers to drift apart. The spec stays anyway, to
 * catch anyone who un-derives it.
 */
export const AI_REVIEW_HOLD_TTL_MS = TOOL_CONFIRMATION_TTL_MS + AI_REVIEW_HOLD_TTL_MARGIN_MS

/**
 * The longest ANY entry this package writes can outlive a purge. The retention bound
 * an operator or a DPO is entitled to be told, and the one this package can defend.
 *
 * It exists because there were two ceilings and only one of them was published. The
 * config validator caps the host's `ai.idempotencyTtlMs` at five minutes, and says
 * why: a completed response's bytes are PII, a purge makes them UNREACHABLE rather
 * than deleted, and this TTL is what reaps them. True, and then the review hold was
 * given a longer, package-chosen lifetime that no host could see, could not configure,
 * and that the published number did not cover. A host shrinking `idempotencyTtlMs` to
 * ten seconds for privacy changed nothing about the single most content-dense thing
 * the package stores.
 *
 * So the bound is stated once, here, as the maximum over every writer, and it is
 * enforced rather than described: `save` and `saveDurable` refuse a longer lifetime,
 * and an architectural spec pins that no writer's TTL exceeds it. If a future entry
 * needs to live longer, this number moves and the documented retention bound moves
 * with it, which is the point of having somewhere for it to move.
 */
export const AI_MAX_RESIDUAL_TTL_MS = AI_REVIEW_HOLD_TTL_MS

/**
 * The kernel `SECRET_CLASS` this package's confirmation MAC key is derived under
 * (`ai:tool-confirmation:v1`), so a leaked key is attributable to one domain and
 * rotating it cannot silently widen to another.
 */
export const AI_TOOL_CONFIRMATION_SECRET_CLASS = 'aiToolConfirmation'

/**
 * The header carrying spent confirmation tokens. A header, not a body field, so the
 * `parseChatBody` grammar (the structural closure that stops a client forging a tool
 * turn) stays untouched; `Idempotency-Key` is the precedent for effect-control
 * metadata riding beside the body. HONEST COST, documented for hosts: headers reach
 * access logs, proxies and APM by default. The short TTL and the principal binding
 * bound the damage; they do not remove it. Scrub this header.
 */
export const AI_TOOL_CONFIRMATION_HEADER = 'x-ai-tool-confirmation'

/** Version prefix on a minted token, so a format change is detectable, never ambiguous. */
export const AI_TOOL_CONFIRMATION_TOKEN_PREFIX = 'aitc1'

/** Bound on one presented token, checked before any parsing or MAC work. */
export const AI_TOOL_CONFIRMATION_TOKEN_MAX_LENGTH = 256

/**
 * Max tokens accepted on one request. Equals {@link MAX_TOOLS_PER_ROUND}: a round
 * can never need more confirmations than it is allowed tool calls, so anything more
 * is a client bug or someone spraying tokens at the MAC.
 */
export const MAX_TOOL_CONFIRMATIONS_PER_REQUEST = MAX_TOOLS_PER_ROUND

/** Bound on the host-authored argument summary a human reads before confirming. */
export const AI_TOOL_ARGS_SUMMARY_MAX_CHARS = 500

/**
 * Depth bound while canonicalizing arguments for hashing, so a cyclic or deep object
 * cannot hang the single pump.
 *
 * It was 8, and 8 was chosen when reaching the bound meant substituting a sentinel.
 * Now reaching it means REFUSING the call, so the number stopped being a
 * hash-precision knob and became an availability one: every legal argument set has to
 * fit under it or a host loses a working tool. Tool arguments are bounded by
 * CHARACTERS rather than by depth ({@link MAX_TOOL_ARGS_CHARS}), and an extracted
 * object is bounded by its schema at {@link MAX_AI_EXTRACT_SCHEMA_DEPTH}, so the bound
 * has to clear the deeper of those two with room to spare. Thirty-two matches the
 * audit walker's own limit and still stops a cycle within microseconds, which is all
 * the bound was ever for.
 */
export const AI_TOOL_ARGS_CANONICAL_MAX_DEPTH = 32

/**
 * Per-tenant integer metrics for the confirmation flow.
 *
 * `ai_tool_confirmation_unmatched` earns its place: a token was PRESENTED and did
 * not verify, which is deliberately NOT a guard trip (the model rephrasing a number
 * would page an operator at 3am for working as designed). Without this counter,
 * "our redactOutput regex ate every token" and "the model re-proposed different
 * arguments" are the same silent signal forever.
 */
export const AI_TOOL_CONFIRMATION_REQUIRED_METRIC = 'ai_tool_confirmation_required'
export const AI_TOOL_CONFIRMATION_UNMATCHED_METRIC = 'ai_tool_confirmation_unmatched'
export const AI_TOOL_ACTION_EXECUTED_METRIC = 'ai_tool_action_executed'
export const AI_TOOL_ACTION_REPLAYED_METRIC = 'ai_tool_action_replayed'

// --- Resilience: request-path Redis reads ---
// Every request-path Redis read routes through the kernel `ResilienceService.run`
// via an injected `runResilient` closure, so a dependency outage degrades by a
// named POLICY (not an ad-hoc per-call try/catch) and emits a uniform
// `DependencyDegraded` event. The dependency name and the per-operation labels are
// fixed constants; the per-operation default policy is a named constant a host can
// override through `config.ai.resilience.<op>.policy`.

/** The logical dependency name for every AI Redis read, passed to `ResilienceService.run`. */
export const AI_RESILIENCE_DEPENDENCY_REDIS = 'redis'

/**
 * Default policy for the conversation-memory read: `fail-open`. A lost history
 * degrades gracefully (the chat runs with no prior turns, bounded by the memory
 * TTL); availability wins. Override via `config.ai.resilience.memory.policy`.
 */
export const DEFAULT_AI_RESILIENCE_MEMORY_POLICY: FailurePolicy = 'fail-open'

/**
 * Default policy for the idempotency read: `fail-open`. A skipped replay is safe
 * (the stream simply runs again); a replay convenience must never take the service
 * down. Override via `config.ai.resilience.idempotency.policy`.
 */
export const DEFAULT_AI_RESILIENCE_IDEMPOTENCY_POLICY: FailurePolicy = 'fail-open'

/**
 * Default policy for the per-key rate-limit consume: `fail-closed`. A blind cost
 * limiter that passes is a denial-of-wallet hole, so an outage refuses the request
 * (mapped to `rate_limit_unavailable`, 503). Override via
 * `config.ai.resilience.rateLimit.policy`.
 */
export const DEFAULT_AI_RESILIENCE_RATELIMIT_POLICY: FailurePolicy = 'fail-closed'

/** Operation labels for the resilience telemetry, one per request-path Redis read. Fixed, never inlined. */
export const AI_RESILIENCE_OP_MEMORY_LOAD = 'ai.memory.load'
export const AI_RESILIENCE_OP_IDEMPOTENCY_LOOKUP = 'ai.idempotency.lookup'
export const AI_RESILIENCE_OP_IDEMPOTENCY_SAVE = 'ai.idempotency.save'
export const AI_RESILIENCE_OP_RATE_LIMIT = 'ai.rate_limit.consume'

// --- Audit consumption pillar ---
// The read/query API, export, incremental verify, retention checkpoint, and anomaly
// watcher. Every bound is a named constant here; no consumption path ever rewrites a
// chained row (seq / checksum / prev_checksum); it reads and appends new artifacts.

/**
 * Default page size for `AiAuditReader.query`. Small on purpose: the audit read is a
 * forensic surface, not a bulk dump (that is `exportStream`). Tunable per request up
 * to {@link MAX_AI_AUDIT_PAGE_SIZE}.
 */
export const DEFAULT_AI_AUDIT_PAGE_SIZE = 50

/** Hard cap on one audit read page. Not host-tunable: it bounds one SELECT's row count. */
export const MAX_AI_AUDIT_PAGE_SIZE = 200

/**
 * Hard `page` ceiling (the OFFSET DoS bound, mirroring the admin controller): Postgres
 * `OFFSET` is O(n), so an unbounded `?page=10000&limit=200` reads and discards millions
 * of rows. Deep walks use the `[from,to]` time range to switch to a `(tenant_id, seq)`
 * range scan instead. Not host-tunable.
 */
export const MAX_AI_AUDIT_PAGE = 1000

/**
 * Rows per page the streaming export (`exportStream`) pulls at a time. Larger than the
 * interactive page size because an export is a bulk, backpressure-bounded walk; the
 * command awaits `drain` between writes, so this only bounds the in-flight batch, never
 * the whole file. Not host-tunable.
 */
export const DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE = 500

/**
 * The retention checkpoint table. A per-(tenant) signed high-water mark
 * `{ last_seq, last_checksum }` an incremental verify seeds FROM. It shares the
 * `backoffice` schema with the audit table (qualified via `qualifyBackofficeTable` with
 * the injected schema, never a `'backoffice'` literal) but is NOT append-only: a
 * checkpoint is upserted forward as `tenant:ai:audit:archive` advances it. Fixed constant.
 */
export const AI_AUDIT_CHECKPOINT_TABLE = 'ai_audit_checkpoints'

/**
 * The off-site replication high-water mark, kept SEPARATE from
 * {@link AI_AUDIT_CHECKPOINT_TABLE} rather than folded into it as extra columns.
 *
 * They are two different claims. The archive mark says "this segment was written to the
 * operator's file"; the replication mark says "these rows exist off this box under
 * receipt R". Sharing a row would let an archive run advance a number a replication
 * never confirmed, and the one question the replication mark exists to answer is
 * precisely which rows are provably elsewhere. Same schema, same non-append-only
 * upsert-forward discipline, no chain row ever touched.
 */
export const AI_AUDIT_REPLICATION_TABLE = 'ai_audit_replication_checkpoints'

/**
 * Rows per batch handed to the replication sink, COUPLED to
 * {@link DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE} and pinned by an architectural spec.
 *
 * The coupling is the feature, not tidiness. The whole point of replication is that the
 * off-site copy is byte-identical to what `tenant:ai:audit:export` produces over the same
 * range, so the same `tenant:ai:audit:verify` walk verifies it and replication adds a
 * copy without adding a second format to trust. Replicating in a different batch size
 * produces different file boundaries, and that property quietly stops holding.
 */
export const DEFAULT_AI_AUDIT_REPLICATION_BATCH_SIZE = DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE

/**
 * Deadline for ONE sink call. A sink is host code reaching an object store over a
 * network, so it can hang rather than fail, and a replication run that hangs is a
 * cron that silently stops replicating while every gauge still reads healthy. On
 * expiry the batch is a failure like any other: the checkpoint does not advance and
 * the next run resumes from the same place. Not host-tunable.
 */
export const AI_AUDIT_REPLICATION_TIMEOUT_MS = 30_000

/**
 * Longest receipt this package will store. A receipt is whatever the sink returned
 * (an S3 version id, a ledger digest, a URL), so it is host-shaped and never parsed,
 * but it IS persisted, and an unbounded string from an external system is how a
 * checkpoint table becomes a place to put a megabyte. Beyond this the batch is a
 * malformed-receipt failure rather than a truncated store.
 */
export const MAX_AI_AUDIT_RECEIPT_LENGTH = 512

/**
 * The replication lag gauge, in `seq` units: how many committed rows have NOT been
 * confirmed off-site. Reported as the WORST lag across tenants with no tenant label,
 * for the same reason every other family here is fleet-summed: a scrape must never fan
 * out per tenant. Tamper evidence nobody is watching is not evidence, which is why this
 * exists at all.
 */
export const AI_AUDIT_REPLICATION_LAG_METRIC = 'ai_audit_replication_lag_seq'

/**
 * Default sliding window for the anomaly watcher: guard-trip velocity is
 * counted per `(tenant, principal, guard)` over this window. 60s balances catching a
 * burst against smoothing normal operation. Tunable via `config.ai.audit.anomaly.windowMs`,
 * clamped to {@link MAX_AI_ANOMALY_WINDOW_MS}.
 */
export const DEFAULT_AI_ANOMALY_WINDOW_MS = 60_000

/** Hard ceiling on the anomaly window (1h), regardless of config. */
export const MAX_AI_ANOMALY_WINDOW_MS = 3_600_000

/**
 * Default trip-count threshold within one window that fires `guard.ai_anomaly`. Tunable
 * via `config.ai.audit.anomaly.threshold`, clamped to {@link MAX_AI_ANOMALY_THRESHOLD}.
 */
export const DEFAULT_AI_ANOMALY_THRESHOLD = 20

/** Hard ceiling on the anomaly threshold, regardless of config. */
export const MAX_AI_ANOMALY_THRESHOLD = 10_000

/**
 * Hard cap on the number of distinct `(tenant, principal, guard)` keys the watcher
 * tracks at once. An unbounded key space is itself a DoS (an attacker spraying distinct
 * principal hashes would grow the map without bound), so the oldest key is evicted at
 * this ceiling. Not host-tunable.
 */
export const MAX_AI_ANOMALY_TRACKED_KEYS = 10_000

/** The per-tenant anomaly metric name, emitted on a threshold breach. Fixed, never inlined. */
export const AI_ANOMALY_METRIC = 'ai_anomaly'

/** The per-tenant metric emitted when a scheduled/alerting verify finds a chain break. Fixed, never inlined. */
export const AI_AUDIT_CHAIN_BROKEN_METRIC = 'ai_audit_chain_broken'

// --- Data at rest (GATED default-off) ---
// Two seams and their validated config fields, both defaulting to EXACTLY today's
// behavior: conversation memory sealed under one fleet-wide APP_KEY, and embeddings
// content/metadata stored plaintext. Selecting `tenant-dek` memory or `encryptContent`
// embeddings is a SEPARATE per-host go (its own review); the plumbing here makes that a
// config flip, not a code change. Both at-rest paths seal through the optional crypto
// peer's per-`(subject × category)` DEK via its fail-closed field-encryption facade, so
// the AI package never touches a raw DEK or a crypto primitive and a crypto-shred makes
// the tenant's data cryptographically irrecoverable.

/**
 * The default conversation-memory encryption mode. `'app-key'` reproduces today
 * byte-for-byte (one fleet-wide `HKDF(APP_KEY)` key, the `aiConversationMemory` secret
 * class). Selecting `'tenant-dek'` is the strengthening: a per-tenant DEK so an APP_KEY
 * leak no longer decrypts every tenant's history and a shred erases one tenant's memory.
 * Tunable via `config.ai.memory.encryption`.
 */
export const DEFAULT_AI_MEMORY_ENCRYPTION = 'app-key'

/** The validated union of memory encryption modes. A value outside it is a boot `fail()`. */
export const AI_MEMORY_ENCRYPTION_MODES = ['app-key', 'tenant-dek'] as const

/**
 * The crypto DEK `CategoryKey` for conversation memory: one memory DEK per tenant on the
 * recommended single-subject scope (`subject = tenantId`). It carries the
 * {@link AI_MEMORY_SECRET_CLASS} domain-separation idiom onto the DEK side, so a memory
 * DEK cannot open an embeddings value or a domain field value. Fixed constant.
 */
export const AI_MEMORY_DEK_CATEGORY = 'ai:conversation-memory'

/**
 * The crypto DEK `CategoryKey` for embeddings content-at-rest, distinct from the memory
 * category so the two DEKs never cross. `subject = tenantId` (one embeddings DEK per
 * tenant). Fixed constant.
 */
export const AI_EMBEDDINGS_DEK_CATEGORY = 'ai:embeddings-content'

/**
 * Default for `config.ai.embedding.encryptContent`. False reproduces today (the `content`
 * column is plaintext). On, `content` seals to enc_v2 ciphertext under the embeddings DEK;
 * `content_hash` is UNAFFECTED (it hashes caller plaintext upstream of storage), so a
 * re-ingest still dedups. The vector column CANNOT be encrypted (ANN search needs it), so
 * this defends a raw text-column dump, not vector inversion.
 */
export const DEFAULT_AI_EMBEDDING_ENCRYPT_CONTENT = false

/**
 * Default for `config.ai.embedding.encryptMetadata`. False keeps metadata plaintext and
 * metadata-scoped retrieval working. On, the `metadata` column seals too, which DISABLES
 * metadata-scoped retrieval (`metadata @> ?::jsonb` cannot run over ciphertext), so a
 * `kind: 'metadata'` scope is then refused fail-closed with
 * `guard.ai_embedding_metadata_scope_conflict` rather than silently returning zero rows.
 */
export const DEFAULT_AI_EMBEDDING_ENCRYPT_METADATA = false

/**
 * Per-tenant counter for a memory read whose per-tenant DEK could not be resolved (KMS/
 * KeyProvider outage, or the DEK was shredded). Distinct from
 * {@link AI_MEMORY_UNDECRYPTABLE_METRIC} so a KMS outage is not mistaken for a botched
 * key rotation. The read still degrades to empty memory (fail-safe), matching today's
 * store-outage posture. Content-free.
 */
export const AI_MEMORY_DEK_UNAVAILABLE_METRIC = 'ai_memory_dek_unavailable'

/**
 * Per-tenant counter for a search row whose sealed `content`/`metadata` would not open
 * (the tenant corpus was shredded, or one row is corrupt). The row is dropped from the
 * result set (fail-safe), consistent with the memory read posture: a shredded-tenant
 * corpus reads empty, never 500. Content-free.
 */
export const AI_EMBEDDING_CONTENT_UNDECRYPTABLE_METRIC = 'ai_embedding_content_undecryptable'

/* ── Provider health circuit ─────────────────────────────────────────────── */
// The AI-owned breaker over LLM and embedding egress. Core's CircuitBreakerService
// stays where it is (it probes the tenant's Postgres, which is a different question);
// this one is observed from real provider outcomes. Every knob has a named default
// here and a MAX_* ceiling where an unbounded value would hurt.

/** Default sliding window the circuit's error and slow-call rates are measured over. */
export const DEFAULT_AI_PROVIDER_CIRCUIT_WINDOW_MS = 60_000

/** Hard ceiling on the window, so a fat-finger cannot turn the rate into an all-time average. */
export const MAX_AI_PROVIDER_CIRCUIT_WINDOW_MS = 600_000

/**
 * Observations required in the window before either arm may trip. This is what makes a
 * false open on low traffic structurally impossible: below it the circuit stays closed no
 * matter how bad the sample looks, because a 1-of-1 failure is not evidence of anything.
 */
export const DEFAULT_AI_PROVIDER_CIRCUIT_VOLUME_THRESHOLD = 20

/** Failure fraction of the window that opens the circuit. */
export const DEFAULT_AI_PROVIDER_CIRCUIT_ERROR_RATE = 0.05

/**
 * Time to first fragment above which a call counts as slow. It is TTFB, not total stream
 * duration: total duration is dominated by how long the answer is, so a threshold on it
 * would trip on a long answer rather than on a sick provider.
 */
export const DEFAULT_AI_PROVIDER_CIRCUIT_SLOW_TTFB_MS = 10_000

/**
 * Fraction of the window that must be slow before the latency arm opens the circuit. Half,
 * deliberately, and much looser than the error arm: one slow answer is normal, and a
 * breaker that opens on a single outlier is a breaker nobody leaves enabled.
 */
export const DEFAULT_AI_PROVIDER_CIRCUIT_SLOW_RATE = 0.5

/** How long the circuit stays open before it admits one probe. */
export const DEFAULT_AI_PROVIDER_CIRCUIT_OPEN_MS = 30_000

/** Hard ceiling on the open window: past this an operator is masking an outage, not riding it out. */
export const MAX_AI_PROVIDER_CIRCUIT_OPEN_MS = 600_000

/**
 * Hard cap on tracked circuits, one per (provider, credential) pair. Not host-tunable: the
 * map is process-local state on the request path, and a host that could raise it could turn
 * a BYOK fleet into unbounded memory.
 */
export const MAX_AI_PROVIDER_CIRCUIT_KEYS = 1_000

/**
 * Hard cap on retained observations per circuit. The rates are then measured over the most
 * recent N in the window rather than all of them, which is the same statistic for any
 * traffic level that matters and keeps the per-call work constant.
 */
export const MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS = 512

/** Per-tenant counter for a request refused because the provider circuit was open. */
export const AI_PROVIDER_CIRCUIT_OPEN_METRIC = 'ai_provider_circuit_open'

/**
 * Per-tenant counter for a request that was re-routed to a second provider after the first
 * one's circuit opened. Opt-in behavior, so this is how an operator sees it actually
 * happening rather than inferring it from a drop in refusals.
 */
export const AI_PROVIDER_CIRCUIT_REROUTED_METRIC = 'ai_provider_circuit_rerouted'

/* ── Currency cost governor ──────────────────────────────────────────────── */
// A per-request estimate in the operator's accounting currency, a hard per-request
// cap, and a per-tenant currency budget. The budget is NOT a second reserve ledger:
// it is one more quota on the kernel's existing reserve/settle/release rails, which
// is where the fail-closed reserve, the operator ceiling, the Redis Lua atomicity and
// the TTL self-heal already live. The price book is the host's, entirely: this
// package ships no vendor price and never converts a currency.

/**
 * The quota name the currency budget is metered under. Colon-free camelCase like
 * `aiTokens`, and DISTINCT from it: a quota name must be metered by exactly one
 * mechanism, and these two measure different things (tokens spent versus money spent)
 * against different plan limits.
 */
export const AI_COST_QUOTA = 'aiCostMicros'

/**
 * Characters per token, the input-side estimator's only assumption, and a HARD cap
 * rather than a default a host may raise.
 *
 * The direction is what matters. A bigger divisor means fewer estimated input tokens,
 * which under-reserves; `QuotaService.settle` clamps a settle to its reservation, so a
 * systematic under-reserve would silently cap the recorded spend and a tenant would
 * appear to be inside a budget it had already blown. Under-estimating is therefore not
 * "slightly off", it is unmetered spend wearing a number. A smaller divisor only
 * over-reserves, which `settle` corrects from the provider's actuals, so the floor is
 * left open and the ceiling is not.
 *
 * Four is the conservative end of the range every current tokenizer sits in for prose.
 * We ship no tokenizer on purpose: one is per-vendor, goes stale on the vendor's
 * schedule rather than ours, and is exactly the hardwiring this package refuses.
 */
export const MAX_AI_CHARS_PER_TOKEN = 4

/** The estimator's default divisor. Equal to the ceiling, so the default is the safe end. */
export const DEFAULT_AI_CHARS_PER_TOKEN = MAX_AI_CHARS_PER_TOKEN

// --- Vision: the bounds on what a request may carry as a picture ---
// `maxPromptChars` stops meaning anything the moment an image is in the request:
// it counts characters, and an image contributes none. These are the separate
// bounds that keep a vision request bounded, and each is a DEFAULT with a hard
// ceiling above it, because a host raising one is raising what a single request
// may make this process hold in memory.

/**
 * Default bound on one image, in bytes of the ORIGINAL upload. Four megabytes is
 * comfortably above a phone photograph of a document and comfortably below the
 * point where a handful of concurrent requests is a memory incident.
 * Tunable via `config.ai.vision.maxImageBytes`.
 */
export const DEFAULT_AI_MAX_IMAGE_BYTES = 4_194_304

/**
 * Hard ceiling on `config.ai.vision.maxImageBytes`. The bytes are read into this
 * process, base64 encoded to go on the wire, and held until the response, so this
 * bound is roughly a third of the peak memory one image costs, times the number
 * of requests in flight.
 */
export const MAX_AI_MAX_IMAGE_BYTES = 16_777_216

/** Default cap on images per request. Tunable via `config.ai.vision.maxImagesPerRequest`. */
export const DEFAULT_AI_MAX_IMAGES_PER_REQUEST = 4

/** Hard ceiling on the per-request image count. */
export const MAX_AI_MAX_IMAGES_PER_REQUEST = 20

/**
 * Default bound on the COMBINED bytes of one request's images. Separate from the
 * per-image bound on purpose: twenty images each just under the single-image cap
 * is a request nobody intended to allow, and neither bound alone catches it.
 * Tunable via `config.ai.vision.maxImageBytesPerRequest`.
 */
export const DEFAULT_AI_MAX_IMAGE_BYTES_PER_REQUEST = 8_388_608

/** Hard ceiling on the combined per-request image bytes. */
export const MAX_AI_MAX_IMAGE_BYTES_PER_REQUEST = 33_554_432

/**
 * Default minimum long edge, in pixels, for an image to be worth a provider
 * call. A 200-pixel photograph of a document does not contain the text, so
 * sending it buys a confident answer read off nothing. Refusing costs the client
 * a 400 and costs the tenant nothing; sending it costs money and returns
 * something worse than an error, because it looks like an answer.
 * Tunable via `config.ai.vision.minImageLongEdgePx`.
 */
export const DEFAULT_AI_MIN_IMAGE_LONG_EDGE_PX = 512

/**
 * Ceiling on the minimum-long-edge setting. This one bounds a host's STRICTNESS
 * rather than its laxity: a minimum of fifty thousand pixels refuses every real
 * photograph, which is a typo rather than a policy.
 */
export const MAX_AI_MIN_IMAGE_LONG_EDGE_PX = 8_192

/**
 * Default deadline for the host's image preparer, in milliseconds. A resize is
 * fast; a preparer that has not answered in eight seconds is stuck, and waiting
 * longer holds a cost reservation open for no gain.
 * Tunable via `config.ai.vision.prepareTimeoutMs`.
 */
export const DEFAULT_AI_IMAGE_PREPARE_TIMEOUT_MS = 8_000

/** Hard ceiling on the preparer deadline. Past this a request is holding rails, not working. */
export const MAX_AI_IMAGE_PREPARE_TIMEOUT_MS = 60_000

/**
 * Ceiling on the image divisor a host's price book may declare, in pixels per
 * input token. Same direction of danger as {@link MAX_AI_CHARS_PER_TOKEN}, for
 * the same reason: a bigger divisor means fewer estimated tokens, which
 * under-reserves, and an under-reserve does not merely mis-record spend, it stops
 * recording it, because `settle` clamps to the reservation.
 *
 * There is deliberately NO default. A vision model whose price book declares no
 * image divisor is refused rather than estimated, because a default here would be
 * this package deciding what a vendor charges for a picture, which is the baked
 * pricing that I10 exists to forbid. The published rule for vision models today
 * sits well under this number; the ceiling only rules out a value that could only
 * have been a mistake.
 */
export const MAX_AI_IMAGE_PIXELS_PER_TOKEN = 10_000

/** Tokens a published price is quoted per, matching how every vendor writes a price sheet. */
export const AI_COST_TOKENS_PER_PRICE_UNIT = 1_000

// --- One shot: the bound on an answer that is held rather than streamed ---
// A streamed answer is bounded by the socket: each fragment is capped and every
// byte leaves the process as it arrives. An answer a caller holds to return as a
// body is not, so it gets a bound of its own, applied to the TOTAL.

/**
 * Default bound on the characters one drained call may accumulate. Roughly sixty
 * thousand tokens of prose, which is above what any current model will produce in
 * one answer, because this bound is not a policy about answer length: the token
 * reservation is. It is the backstop for a provider that reports zero tokens per
 * fragment and keeps writing, where the token rail would never trip.
 */
export const DEFAULT_AI_MAX_ONE_SHOT_CHARS = 262_144

/**
 * Hard ceiling on the one-shot bound. The accumulated answer sits in process
 * memory for the life of the call, once per request in flight, so raising this is
 * raising what a burst of concurrent extractions costs this process.
 */
export const MAX_AI_MAX_ONE_SHOT_CHARS = 1_048_576

// --- Extraction: validating what the model wrote before a host believes it ---
// A structured answer is a forced tool call whose arguments are the answer, so
// these bound the same three things the tool-input side bounds (how much text is
// parsed, how many times we ask again, how long a host validator may take) at
// sizes an extraction actually needs.

/**
 * Default bound on the raw JSON text of one extraction, enforced BEFORE
 * `JSON.parse`. Larger than the tool-argument bound because they are different
 * shapes of thing: a tool call carries a handful of arguments, while an
 * extraction carries the document. Tunable via `config.ai.extract.maxOutputChars`.
 */
export const DEFAULT_AI_MAX_EXTRACT_CHARS = 32_768

/**
 * Hard ceiling on the extraction parse bound. It matches the one-shot default,
 * which is the real backstop upstream: text past that never accumulated in the
 * first place, so a larger bound here would only be describing a string that
 * cannot exist.
 */
export const MAX_AI_MAX_EXTRACT_CHARS = 262_144

/**
 * Default number of times an invalid answer is asked for again, on top of the
 * first attempt. One, because the second attempt is where nearly all of the
 * value is: a model that got the shape wrong once usually fixes it when told
 * exactly which field was wrong, and a model that gets it wrong twice is
 * answering a schema it cannot satisfy, which more attempts do not cure.
 * Tunable via `config.ai.extract.maxRepairAttempts`.
 */
export const DEFAULT_AI_EXTRACT_REPAIR_ATTEMPTS = 1

/**
 * Hard ceiling on re-asks. Every one of them is a whole priced call against the
 * same reservation, so this is a spend bound as much as a latency bound: at four
 * total attempts a request that is going to fail has already cost four times
 * what a request that succeeds does.
 */
export const MAX_AI_EXTRACT_REPAIR_ATTEMPTS = 3

/**
 * Default deadline for the host's `parseOutput`, in milliseconds. Validating a
 * parsed object is arithmetic, not I/O; a validator that has not answered in two
 * seconds is doing something else, and waiting holds the request and its cost
 * reservation open for nothing. Tunable via `config.ai.extract.parseTimeoutMs`.
 */
export const DEFAULT_AI_OUTPUT_PARSE_TIMEOUT_MS = 2_000

/** Hard ceiling on the `parseOutput` deadline. */
export const MAX_AI_OUTPUT_PARSE_TIMEOUT_MS = 30_000

/**
 * Bound on the turns a host's extraction preamble may carry.
 *
 * Small on purpose. A preamble is a standing instruction, not a scripted
 * conversation, and a host reaching for a tenth turn is usually reconstructing a
 * few-shot example set that belongs in the schema's own field descriptions, where
 * it is validated, versioned with the schema and costed once.
 */
export const MAX_AI_EXTRACT_PROMPT_TURNS = 8

/**
 * Bound on the combined characters of the extraction preamble.
 *
 * This is a spend bound before it is a safety bound: the preamble is re-sent on
 * every extraction and on every re-ask, so its characters are the one part of the
 * request that is paid for over and over. 16 KiB is several pages of instructions,
 * which is well past the point where more prose stops helping a model.
 */
export const MAX_AI_EXTRACT_PROMPT_CHARS = 16_384

/**
 * Bound on the digits of a field marked exact.
 *
 * Not a policy about how big a number may be: it is a bound on what this package
 * hands to a host's decimal library. Forty digits is beyond any real amount,
 * quantity or rate, and short enough that an adversarial numeral is a rejection
 * rather than work for whatever parses it next.
 */
export const MAX_AI_EXACT_NUMERAL_DIGITS = 40

/**
 * Ceiling on how deep an extraction schema may nest. The validator recurses in
 * step with the schema, so bounding the schema at declaration time is what bounds
 * the recursion at request time. Sixteen is far past any document shape and well
 * short of a stack.
 */
export const MAX_AI_EXTRACT_SCHEMA_DEPTH = 16

/**
 * Ceiling on the host's word for what a field refers to (`x-ref`). It travels into
 * guard metadata and an audit note, both of which are bounded, so it is bounded at
 * the declaration rather than truncated later where nobody would see it happen.
 */
export const MAX_AI_REFERENCE_KIND_CHARS = 64

/**
 * Ceiling on how many references one answer may carry into the host's resolver.
 *
 * This is the bound that matters most, because the seam it protects points from a
 * MODEL at a host's database. Without it, a schema with an array of line items and
 * a document with a thousand of them is one extraction turning into a thousand
 * lookups: an amplifier whose input is a document somebody uploaded. An answer over
 * the bound is refused rather than truncated, because resolving the first hundred
 * and shrugging at the rest would report "every reference resolved" about an answer
 * that was never fully checked.
 *
 * Tunable down by the host through `config.ai.extract.maxReferences`, never up.
 */
export const MAX_AI_REFERENCES_PER_ANSWER = 64

/** Default reference budget when the host names none. */
export const DEFAULT_AI_MAX_REFERENCES = 16

/**
 * How many reference lookups run at once. `mapWithConcurrency`, never `Promise.all`:
 * the difference is whether a bounded pool queues against the host's connection pool
 * or the whole answer arrives at it in one instant.
 */
export const DEFAULT_AI_REFERENCE_CONCURRENCY = 4
export const MAX_AI_REFERENCE_CONCURRENCY = 16

/**
 * Total deadline for resolving EVERY reference on one answer, in ms. Total rather
 * than per-lookup on purpose: a per-lookup deadline multiplied by the reference
 * budget is the real worst case, and it is the number a client waits through.
 */
export const DEFAULT_AI_REFERENCE_TIMEOUT_MS = 2_000
export const MAX_AI_REFERENCE_TIMEOUT_MS = 30_000

/**
 * Ceiling on the host's name for a cross-field rule. Same reasoning as the `x-ref`
 * kind above: it travels into guard metadata and an audit note, both bounded, so it
 * is bounded where somebody can see it rather than truncated where nobody can.
 */
export const MAX_AI_FIELD_PREDICATE_NAME_CHARS = 64

/**
 * How many cross-field rules one deployment may declare.
 *
 * Unlike the reference budget this is a bound on the HOST's declaration rather than
 * on the model's answer, because the rules are fixed at boot and the document cannot
 * add any. It is here so the per-answer cost of the whole set stays a number
 * somebody chose: every rule runs on every extraction it applies to, so an unbounded
 * list is unbounded work on the request path.
 */
export const MAX_AI_FIELD_PREDICATES = 32

/**
 * Total deadline for running EVERY applicable rule on one answer, in ms. Total for
 * the same reason the reference deadline is: per-rule multiplied by the rule count
 * is the real worst case, and it is what a client waits through.
 */
export const DEFAULT_AI_PREDICATE_TIMEOUT_MS = 2_000
export const MAX_AI_PREDICATE_TIMEOUT_MS = 30_000

/**
 * Ceiling on the host's name for a review rule. Same reasoning as the cross-field
 * rule name above: it travels into guard metadata, an audit row and the challenge a
 * client renders, all bounded, so it is bounded once here.
 */
export const MAX_AI_EXTRACT_REVIEW_RULE_NAME_CHARS = 64

/**
 * How many review rules one deployment may declare. A bound on the HOST's
 * declaration rather than on the answer, exactly like the cross-field rule budget:
 * every applicable rule runs on every extraction, so an unbounded list is unbounded
 * work on the request path.
 */
export const MAX_AI_EXTRACT_REVIEW_RULES = 32

/**
 * Total deadline for deciding whether one answer needs a person, in ms.
 *
 * Its own number rather than the cross-field one, and that separation is the point.
 * A rule that hangs must not decide the verdict for a rule of the other kind: "the
 * answer could not be checked" and "we do not know whether a person is needed" are
 * different refusals addressed to different people, and one shared raced deadline
 * would let either wear the other's name.
 */
export const DEFAULT_AI_REVIEW_TIMEOUT_MS = 2_000
export const MAX_AI_REVIEW_TIMEOUT_MS = 30_000

/**
 * The namespace a held extraction's confirmation is recorded under, in the ledger row
 * and in guard metadata: `extract:<schema>`.
 *
 * Readability only, and that has to be said out loud because it looks like a control
 * and is not one. A tool name is validated as non-empty and nothing else, so a host
 * may legally register a tool called `extract:invoice`. What actually keeps the two
 * token families apart is that they are minted under different HKDF domains, so one
 * cannot verify against the other whatever any name string happens to say.
 */
export const AI_EXTRACT_REVIEW_NAME_PREFIX = 'extract:'

/**
 * The derivation trace's own version, carried inside the JSON so a reader years from
 * now knows which shape it is holding without consulting a release note.
 */
export const AI_DERIVATION_TRACE_VERSION = 1

/**
 * Bound on one serialized derivation trace.
 *
 * Reaching it drops the trace rather than truncating it, and that is the whole reason
 * the number exists rather than a slice. Half an account of an extraction reads like a
 * complete one while omitting the rule that mattered, and nobody looking at the row
 * later can tell which it is. A null says plainly that there is no account.
 */
export const AI_DERIVATION_TRACE_MAX_CHARS = 16_384

/**
 * Default fraction of the currency budget at which the response starts carrying a
 * warning header. A signal, never a refusal: the hard stop is the budget itself.
 */
export const DEFAULT_AI_COST_SOFT_THRESHOLD = 0.8

/** Bound on the opaque currency label. It is printed, never parsed, so it only has to be short. */
export const MAX_AI_COST_CURRENCY_CHARS = 16

/**
 * Ceiling on the per-request cap, in micros. Not a limit on what a request may cost so
 * much as a guard on the config: a cap this large is indistinguishable from no cap, and
 * writing one usually means a unit mistake (currency units typed where micros were meant).
 */
export const MAX_AI_COST_REQUEST_MICROS = 1_000_000_000_000

/**
 * Per-tenant counter for a settle that would have exceeded its reservation, i.e. the
 * estimate came in under what the provider actually charged. `settle` clamps to the
 * hold, so without this counter a systematic under-estimate is invisible: spend simply
 * stops being recorded past the reservation and the budget looks healthy. One clamp is
 * noise; a rate of them means the estimator needs re-calibrating.
 */
export const AI_COST_ESTIMATE_CLAMPED_METRIC = 'ai_cost_estimate_clamped'

/**
 * Per-tenant counter for a cost reservation whose release failed.
 *
 * Any single one is harmless: `QuotaReservation` carries a TTL, so an unreleased hold
 * expires on its own and the budget heals with no reaper and no reconciliation job. The
 * counter exists so a PATTERN of them stays visible, because a persistent release
 * failure means holds sit for the whole TTL and the effective budget shrinks.
 */
export const AI_COST_RESERVE_ORPHANED_METRIC = 'ai_cost_reserve_orphaned'

/** Per-tenant counter of requests admitted while already past the soft threshold. */
export const AI_COST_SOFT_THRESHOLD_METRIC = 'ai_cost_soft_threshold'

/** Per-tenant counter of micros settled, so spend is visible without reading the quota keys. */
export const AI_COST_MICROS_METRIC = 'ai_cost_micros'

/**
 * Response headers carrying the tenant's budget position back to the CLIENT, not just to
 * the operator. A client that learns it is near the ceiling can slow down; one that only
 * finds out through a 402 cannot. Both are omitted entirely when no budget applies, since
 * a header saying "unlimited" is worse than no header.
 */
export const AI_BUDGET_REMAINING_HEADER = 'X-Ai-Budget-Remaining'
export const AI_BUDGET_WARNING_HEADER = 'X-Ai-Budget-Warning'

// --- Capability routing: the bounds on reading the host's model catalog ---
// Which models a deployment has is host data, so the only numbers that belong in
// the library are the ones bounding how long we will wait for that data and how
// much of it we will walk on a request path.

/**
 * Default deadline for the host's model catalog resolver. Two seconds, matching
 * the policy resolver, because both answer the same kind of question at the same
 * point in a request and a host that tuned one has already decided what it thinks
 * a config lookup should cost. Tunable via `config.ai.models.resolverTimeoutMs`,
 * clamped to {@link MAX_AI_MODEL_CATALOG_TIMEOUT_MS}.
 */
export const DEFAULT_AI_MODEL_CATALOG_TIMEOUT_MS = 2_000

/**
 * Hard ceiling on that deadline. A catalog lookup runs before a model is chosen
 * and therefore before anything is reserved or dialed, so a host that lets it run
 * for a minute has bought a minute of held connection for every request that will
 * end in a refusal.
 */
export const MAX_AI_MODEL_CATALOG_TIMEOUT_MS = 30_000

/**
 * The most models this package will walk on a request path.
 *
 * Not configurable, and deliberately: the catalog is filtered and ranked once per
 * request, so its size is latency every caller pays. A deployment past this many
 * models is not describing what it can dial, it is shipping a vendor's whole
 * price sheet, and the honest answer to that is a refusal rather than a request
 * path that quietly gets slower as somebody's table grows.
 */
export const MAX_AI_MODEL_CATALOG_ENTRIES = 512

/**
 * The most self-hosted origins one deployment may declare.
 *
 * A boot-time bound rather than a request-path one: the list is read when a
 * provider is built and compared by exact origin, so its size costs nothing per
 * request. It is bounded anyway because of what the list IS. Every entry is an
 * address exempted from the pin's range checks, so the list is the deployment's
 * whole answer to "which non-public endpoints may this process dial", and that
 * answer should be short enough for a reviewer to read in one sitting. A config
 * that needs hundreds is not describing its own infrastructure any more.
 */
export const MAX_AI_SELF_HOSTED_ORIGINS = 16

/**
 * How long one reachability probe may take before it is reported as a timeout.
 *
 * A constant rather than config, because there is no deployment for which a
 * different number is right. The probe asks for model metadata, which a server
 * answers out of memory: a box that is up replies in milliseconds even mid-load,
 * and one that needs three seconds to say what models it has is a box the operator
 * wants to hear about. Tuning this up would only convert "your endpoint is not
 * answering" into "your doctor run takes longer and then says the same thing".
 */
export const AI_PROBE_DEADLINE_MS = 3_000

/**
 * The longest task name a request may declare.
 *
 * A request-path bound rather than a config one: the name arrives on the wire, is
 * matched against the host's declarations, and ends up in a refusal message an
 * operator reads. A name longer than this is not a task, and matching it would be
 * work done on a caller's say-so.
 */
export const MAX_AI_TASK_NAME_CHARS = 64

/**
 * The most candidates the router asks the price book about on one request.
 *
 * The price book is host code, and a filter that consults it once per candidate is
 * an amplifier: one request against a well-declared catalog would become dozens of
 * calls into somebody's database. Probing in rank order and stopping at the first
 * priced model means the ordinary deployment, whose price book covers everything,
 * spends exactly one; the bound is what a deployment with a half-covered price
 * book pays before the cost gate refuses the request properly.
 *
 * Not configurable for the same reason {@link MAX_AI_MODEL_CATALOG_ENTRIES} is
 * not: it is latency on a path every caller shares, and a host that wants a
 * different model chosen has a comparator for saying so.
 */
export const MAX_AI_ROUTE_PRICE_PROBES = 8

/**
 * How long the per-tenant re-route consent resolver has to answer, in milliseconds.
 *
 * Fixed rather than configurable, and one second rather than the two the catalog
 * gets, because of when it is asked: the only reason anybody is reading it is that a
 * provider has just been found unhealthy, so the request is already having a bad
 * time and this number is added to a latency somebody is about to be paged about.
 * A host whose consent lookup needs longer than a second is describing a lookup that
 * wants a cache in front of it, not a longer deadline on the outage path.
 *
 * Running out of time answers NO, which costs a re-route that might have been
 * permitted and never costs data leaving a jurisdiction it was promised to.
 */
export const MAX_AI_REROUTE_CONSENT_MS = 1_000

// --- Streaming outcome counters ---
// The spine emitted these four as inline string literals. They are named here
// for the same reason every other metric name is: the Prometheus bridge maps
// names to families, and a name that exists in two places eventually exists in
// two spellings, at which point a dashboard silently loses half its data.

/** Per-tenant counter of chat requests that reached the streaming spine. */
export const AI_REQUESTS_METRIC = 'ai_requests'

/** Per-tenant counter of model tokens settled against the reservation. */
export const AI_TOKENS_TOTAL_METRIC = 'ai_tokens_total'

/** Per-tenant counter of streams that ended abnormally. */
export const AI_ERRORS_METRIC = 'ai_errors'

/** Per-tenant counter of streams the client hung up on. */
export const AI_STREAM_DISCONNECTS_METRIC = 'ai_stream_disconnects'

/**
 * The span taxonomy for one AI request.
 *
 * `ai.request` is the root: it opens in the controller, so the phases that run
 * BEFORE a byte is streamed (authorization, the input guard, retrieval, the cost
 * gate) are inside the trace rather than invisible prologue. `ai.provider_call`
 * replaces what used to be the single `ai.stream` span, which was the only span
 * this package emitted and therefore attributed every millisecond of a slow
 * request to "the model", whether or not the model was the slow part.
 *
 * `ai.output_guard` wraps the stream ONCE, not once per fragment. A span per
 * fragment is a tracing cardinality bomb: a thousand-fragment answer would
 * produce a thousand spans of a few microseconds each, and the fragment count is
 * an attribute anyway. Sampling is the host OTel SDK's job, not ours.
 *
 * Deliberately NOT configurable. A span name a host can rename is a span name
 * nobody can write a dashboard or an alert against.
 */
export const AI_SPAN = {
  request: 'ai.request',
  inputGuard: 'ai.input_guard',
  retrieval: 'ai.retrieval',
  costGate: 'ai.cost_gate',
  providerCall: 'ai.provider_call',
  outputGuard: 'ai.output_guard',
  auditWrite: 'ai.audit_write',
} as const

export type AiSpanName = (typeof AI_SPAN)[keyof typeof AI_SPAN]
