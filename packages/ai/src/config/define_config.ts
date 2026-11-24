import type { HttpContext } from '@adonisjs/core/http'
import type { MultitenancyConfig, TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { FailurePolicy } from '@adonisjs-lasagna/sol/observability'
import { resolveAiPreset } from './config_preset.js'
import type { AiDlpAction, AiDlpDetector, AiPreset } from './constants.js'
import type { AIToolDefinition } from './ai_provider_contract.js'
import type { ImagePreparer } from './image_preparer.js'
import type { DocumentPaginator } from './document_paginator.js'
import type { OutputParser } from './output_parser.js'
import type { AIReferenceResolver } from './reference_resolver.js'
import type { AIFieldPredicate } from './field_predicate.js'
import type { AIExtractReviewRule } from './review_rule.js'
import type { AiModelCapability, AiRouteCriterion, ModelCatalogResolver } from './model_catalog.js'
import type { ModelCatalog } from './model_catalog.js'
import type { AiAuditReplicationSink } from '../audit/audit_seam.js'
import type { AiAuditAnchorMode } from './constants.js'
import type { ExtractSchema } from '../extraction/extract_schema.js'
import type { AIComplianceConfig, Obligation, RegulatoryProfile } from '../compliance/types.js'

export type {
  AIComplianceConfig,
  ApplicableProfilesResolver,
  Obligation,
  ObligationRequirement,
  RegulatoryProfile,
} from '../compliance/types.js'

/**
 * The shipped AI provider names. `(string & {})` keeps autocomplete for the
 * built-ins while admitting a custom / BYOK provider a host registers on the
 * `AIProviderRegistry`. Owned by the AI satellite (not core) so core's frozen
 * public type stays free of satellite-specific shapes. Mirrors billing's
 * `BillingDriverChoice`.
 */
export type AIProviderName = 'claude' | 'deepseek' | 'kimi' | (string & {})

/**
 * Per-provider configuration block. The key is read from the environment by the
 * host (never hardcoded); `baseUrl` is the BYOK / self-host override (validated
 * against the SSRF guard before use); `defaultModel` is the model used when a
 * request omits one; `allowedModels` is the per-provider model allow-list that
 * extends provider gating down to model granularity. `apiVersion` pins the
 * Anthropic version header for the Claude provider and is ignored by the others.
 */
export interface AIProviderConfig {
  /** Secret API key. Read from the environment (e.g. `ANTHROPIC_API_KEY`). Never logged, never placed in a prompt or error. */
  apiKey: string
  /** BYOK / self-host base URL. Defaults to the provider's public endpoint. Validated against the SSRF guard. */
  baseUrl?: string
  /** Model used when a request does not specify one. Defaults to the provider's built-in recommended model. */
  defaultModel?: string
  /** Per-provider model allow-list. When present, a requested model outside it is rejected. */
  allowedModels?: string[]
  /** Claude only: the `anthropic-version` header value. Ignored by OpenAI-compatible providers. */
  apiVersion?: string
}

/**
 * The model endpoints this deployment runs itself.
 *
 * Every AI egress goes through the kernel's IP-pinned fetch, which refuses a
 * non-HTTPS URL and every loopback, private and link-local address. That is the
 * right posture for a destination somebody else influences, and it is why a
 * self-hosted model server was, until this block existed, unreachable: vLLM,
 * Ollama and TGI speak the OpenAI wire format and would otherwise have worked,
 * but they answer on `http://` at an address the pin exists to refuse. So did the
 * `local-only` residency posture, which asks for an endpoint the transport could
 * not dial.
 *
 * Declaring an origin here says: I run this, on my network, and I am vouching for
 * it in the same file that holds my database password. That is a different claim
 * from anything the pin protects against, and the alternative is worse rather
 * than safer, because the only way to serve a model of your own today is to put a
 * public certificate in front of it and push traffic that could have stayed on
 * the internal network out onto the internet and back.
 *
 * What declaring an origin does NOT buy: redirects are still never followed,
 * deadlines and cancellation still apply, the egress is still audited and still
 * subject to every gate in the chain, and a request-supplied URL is never
 * compared against this list. Only a `baseUrl` the operator wrote is.
 */
export interface AISelfHostedConfig {
  /**
   * Exact origins, each `scheme://host[:port]` with nothing after the host.
   *
   * Matched whole, with no wildcard and no suffix rule, so
   * `http://vllm.internal:8000` admits neither `http://vllm.internal.example.com`
   * nor a second port on the same host. Boot refuses an entry carrying a path,
   * query, fragment or credentials rather than quietly ignoring the extra, since
   * an operator who wrote one believes it narrows the grant and it would not.
   */
  origins: readonly string[]
}

/**
 * The vector-store / embedding block. Present when a host opts into
 * embeddings. It configures the single embedding provider (a generic
 * OpenAI-compatible backend by default) plus the storage shape. `dimension` is
 * baked into the `vector(N)` column at migrate time and validated to 1..2000 at
 * boot. `maxEmbeddingTokens` is a FLOOR on what one request reserves against
 * `aiTokens`, the figure itself being derived from the character bound over
 * `cost.charsPerTokenEstimate`. `authorizeIngestion` is the write gate (distinct from
 * `authorizeAIAccess`), and the `*Max*` bounds cap one ingest request.
 */
export interface AIEmbeddingConfig extends AIProviderConfig {
  /** The embedding provider name (a registered `AIEmbeddingProviderContract`). Default `'openai-compatible'`. */
  provider?: AIProviderName
  /** The vector dimension baked into the embeddings column. Default 1536; must be 1..2000. */
  dimension?: number
  /**
   * A FLOOR on the `aiTokens` one embedding request reserves. Default: derived.
   *
   * Q3 (D5-I3) changed what this field is and the change is worth reading before setting it. It
   * was the whole reservation, a free-standing 512 multiplied by the chunk count, so the number no
   * bound and no divisor produced was what every embedding request held: four-fold short in the
   * default posture and about 500x short on a `sourceUrl` ingest, where the whole fetched document
   * goes in as one text. The reservation is DERIVED now, at each of the three reserve sites, from
   * the character bound that request is subject to over `cost.charsPerTokenEstimate`, which is the
   * same bound and the same divisor the currency estimate reads.
   *
   * So what this field does is raise the hold, never lower it: the site reserves whichever of the
   * two is larger, and boot REFUSES a value below what `maxChunkChars` over the divisor implies.
   * One direction, and it is the safe one. Over-reserving is corrected by settle, which releases
   * what was not spent; under-reserving is not, because settle clamps to the reservation, so the
   * excess stops being RECORDED and the budget reads healthy while it is being spent.
   *
   * Unset is the honest default and the one to prefer: the derivation follows `maxChunkChars` and
   * the divisor when a host changes either, and a number written here does not.
   */
  maxEmbeddingTokens?: number
  /** Max characters per input chunk. A longer chunk is a 400 before any cost. */
  maxChunkChars?: number
  /** Max chunks in one ingest request. */
  maxBatchChunks?: number
  /** Max serialized bytes of a chunk's `metadata` object. */
  maxMetadataBytes?: number
  /**
   * Max bytes of a document fetched by `sourceUrl` (through the SSRF-pinned
   * fetch). The transfer is streamed and aborted the moment the running total
   * crosses this cap, so the body is never fully buffered first. Default 1 MiB.
   */
  ingestionMaxBytes?: number
  /**
   * Request deadline in ms for a `sourceUrl` document fetch. A slow or hung
   * upstream (past the SSRF pin) is aborted at this deadline rather than pinning
   * an ingest worker. Default 10000.
   */
  ingestionTimeoutMs?: number
  /**
   * The write authorization gate: called before an ingest reserves or embeds
   * anything. Return `false` or throw to deny with a 403 (`ingestion_denied`).
   * Distinct from {@link AiConfig.authorizeAIAccess} (which gates "may this
   * caller use AI at all"); this gates "may this caller write to the index".
   */
  authorizeIngestion?: TenantAccessSeam
  /**
   * Encrypt the `content` column at rest under a per-tenant DEK (gated).
   * Default false (plaintext, today's behavior). Turning it on is a SEPARATE per-host
   * go: it requires the optional crypto satellite (boot fails closed if it is selected
   * without crypto installed) and seals `content` to enc_v2 ciphertext before insert,
   * decrypting the O(limit) returned rows after the ANN scan. `content_hash` is
   * UNAFFECTED (it hashes caller plaintext upstream of storage, so a re-ingest still
   * dedups), and `source`/`actor` stay plaintext (they key purge and ACL).
   *
   * HONEST RESIDUAL: the embedding VECTOR cannot be encrypted (ANN search needs it) and
   * stays approximately invertible to source text. This defends a raw `content` column
   * dump (a `pg_dump`, a replica snapshot, a mis-scoped analytics read), NOT vector
   * inversion; physical isolation remains the real embedding control.
   */
  encryptContent?: boolean
  /**
   * Also encrypt the `metadata` column at rest (gated). Default false. This is
   * MUTUALLY EXCLUSIVE with metadata-scoped retrieval: the `metadata @> ?::jsonb`
   * containment predicate cannot run over ciphertext, so with this on a `RetrievalScope`
   * of `kind: 'metadata'` is refused fail-closed with
   * `guard.ai_embedding_metadata_scope_conflict` rather than silently returning zero
   * rows. Leave false unless the host has no metadata-ACL retrieval and metadata secrecy
   * is worth losing metadata-scoped search.
   */
  encryptMetadata?: boolean
  /**
   * Move a `sourceUrl` ingest off the request path and onto the tenant's queue.
   * Absent (the default) is today's behavior byte for byte.
   */
  ingestion?: AIIngestionConfig
}

/**
 * The async ingestion offload. `POST /ai/embed` with a `sourceUrl` is the one
 * request-path operation in this package that fetches an arbitrary document over
 * the network, embeds it remotely and writes rows; enabling this returns 202 with
 * a job id instead, and the work runs on the tenant's own BullMQ queue.
 *
 * This package stays dispatch-only, exactly as the kernel is: it never spawns a
 * `Worker`. The host's per-tenant worker matches on the job name and calls the
 * exported processor, which is what keeps concurrency, retries and graceful
 * shutdown in the operator's hands.
 */
export interface AIIngestionConfig {
  /**
   * Off by default. On, a `sourceUrl` ingest is queued (202 + `{ jobId }`) and
   * its status is read from `GET /ai/embed/jobs/:id`. A request carrying BOTH a
   * `sourceUrl` and inline `input` is then refused, because the job payload
   * deliberately carries no document text and silently dropping the inline half
   * would lose caller data.
   *
   * HONEST COST: this does not make an ingest faster or cheaper, it moves the
   * deadline off the request. The job re-fetches the document, so a URL whose
   * content changed between submit and run ingests the new content; job
   * durability is the queue's, so losing Redis loses queued jobs (their holds
   * expire on the reservation TTL, but the work must be resubmitted).
   */
  enabled?: boolean

  /**
   * How many documents one batched ingest may name (`{ items: [...] }` on
   * `POST /ai/embed`). Default 25, hard ceiling 200, and only meaningful while
   * {@link enabled} is on: a batch is always queued, because fifty document
   * fetches inside one request is precisely the deadline the offload removes.
   *
   * HONEST COST, and it is why the default is small: the submit places two quota
   * reservations and writes one audit intent row PER ITEM before it answers, so
   * raising this lengthens your own submit. It is also the multiplier on the
   * tenant's budget, which is held for this many worst-case documents from the
   * 202 until the worker settles each one.
   */
  maxDocuments?: number
}

/**
 * How a {@link RetrievalFilter} scopes a tenant's corpus to what THIS user may
 * see. A discriminated union so the intent is explicit and exhaustive:
 * `all` is the whole tenant corpus, `sources` an allow-list over the provenance
 * `source` key (an empty list is a valid "sees nothing"), `metadata` a jsonb
 * containment match. Tenant isolation is always enforced underneath this
 * scope; it only narrows retrieval WITHIN the already tenant-scoped index.
 */
export type RetrievalScope =
  | { readonly kind: 'all' }
  | { readonly kind: 'sources'; readonly sources: readonly string[] }
  | { readonly kind: 'metadata'; readonly match: Record<string, unknown> }

/**
 * The per-user document ACL hook. Called with the request context and the
 * resolved tenant, it returns the {@link RetrievalScope} a retrieval is narrowed
 * to. Distinct from {@link AiConfig.authorizeAIAccess} ("may this caller use AI
 * at all"): this answers "WHICH of the tenant's documents may this caller
 * retrieve". A throw or an invalid return is fail-closed (403
 * `retrieval_denied`). When the hook is ABSENT, retrieval is fail-closed too
 * (every request is refused) UNLESS the host opts into the whole tenant corpus
 * with {@link AiConfig.acknowledgeUnscopedRetrieval} (tenant isolation still
 * holds); the `ai_retrieval_gate` doctor check and a boot warning keep that
 * decision visible.
 */
export type RetrievalFilter = (
  ctx: HttpContext,
  tenant: TenantModelContract
) => RetrievalScope | Promise<RetrievalScope>

/**
 * The retrieval (RAG) block, present when a host opts into similarity
 * search over the vector store. `retrievalFilter` is the per-user document ACL;
 * the bounds cap a retrieval request and the size of a retrieved context
 * block folded into a chat prompt (an output bound). Retrieval reuses the
 * embedding provider from {@link AIEmbeddingConfig} to embed the query, so
 * `config.ai.embedding` must be present for retrieval to work.
 */
export interface AIRetrievalConfig {
  /** The per-user document ACL. Absent means the whole tenant corpus (a documented honest limit). */
  retrievalFilter?: RetrievalFilter
  /** Default number of nearest matches when a request omits one. Default 8. */
  defaultLimit?: number
  /** Hard cap on the number of matches one request may ask for. Default 50. */
  maxLimit?: number
  /** Max characters of the query text. A longer query is a 400 before any cost. Default 4000. */
  maxQueryChars?: number
  /** Max retrieved documents folded into one chat context block. Default 8. */
  maxContextItems?: number
  /** Max characters of the fenced retrieved context block injected into a chat prompt. Default 8000. */
  maxContextChars?: number
}

/**
 * The conversation memory block, present when a host opts into
 * per-(tenant,user,session) chat history. Memory is encrypted at rest (enc_v2,
 * its own secret class), TTL-bounded in Redis, and replayed into the context as
 * `user`/`assistant` turns (never `system`, so a poisoned turn cannot rewrite
 * the instructions). Sessions are server-minted and HMAC-bound to the
 * (tenant, {@link AiConfig.resolvePrincipal | principal}) pair, so a client
 * cannot supply or guess one to reach another principal's memory; the
 * `X-Ai-Session` response header hands the token back on the first turn. Absent
 * block means chat stays stateless and `sessionId` keeps its opaque idempotency-scope
 * meaning. Requires a resolvable principal; without one the `ai_memory` doctor
 * check warns and memory is inert.
 */
export interface AIMemoryConfig {
  /** Prior exchanges (user+assistant pairs) replayed into a chat context; older ones are dropped. Default 20. Must be >= 1. */
  maxTurns?: number
  /** Character budget for the replayed memory block, folded within `maxPromptChars`. Default 8000. */
  maxChars?: number
  /** Sliding TTL for a session's memory in ms, refreshed each turn. Default 86400000 (24h). */
  ttlMs?: number
  /**
   * At-rest key strategy for stored memory (gated). Default `'app-key'`
   * reproduces today byte-for-byte: one fleet-wide `HKDF(APP_KEY)` key under the
   * `aiConversationMemory` secret class. `'tenant-dek'` is the strengthening: a
   * per-tenant DEK from the optional crypto satellite, so an APP_KEY leak no longer
   * decrypts every tenant's history and a crypto-shred of one tenant's memory DEK makes
   * that tenant's memory cryptographically irrecoverable (even from a pre-shred backup).
   *
   * Selecting `'tenant-dek'` is a SEPARATE per-host go: it lands on the memory hot path
   * (every turn read/written) and boot FAILS CLOSED if it is selected without the crypto
   * satellite installed. It raises the AT-REST bar, not the runtime bar (a live-process
   * compromise still sees decrypted turns), and it retires the `OLD_APP_KEY` re-encrypt
   * grace on that path (KEK rotation is handled inside the KeyProvider). See
   * `design/ai-enterprise-hardening/05-data-at-rest.md`.
   */
  encryption?: 'app-key' | 'tenant-dek'
}

/**
 * The append-only audit block. Audit is ON by default when
 * `config.ai` is present (attribution is a security control, so fail-closed):
 * every chat / embedding / retrieval choke point writes a non-PII, hash-chained
 * row into the append-only `backoffice.ai_audit_logs` table, and a write outage
 * fails the request (503). A completed SSE stream cannot be un-sent, so a chat
 * audit outage instead trips `guard.ai_audit_write_failed` and leaves a seq gap
 * that `tenant:ai:audit:verify` reports. External WORM/SIEM anchoring reuses the
 * kernel `AuditLogDestinationRegistry`, so it is wired the host way, not here.
 */
export interface AIAuditConfig {
  /**
   * Persist AI audit rows. Default true when `config.ai` is present. Setting it
   * false disables the DB-backed audit entirely (the choke-point events fall back
   * to the no-op sinks) and silences the `ai_audit` doctor check.
   */
  enabled?: boolean
  /**
   * The read/query authorization gate for the audit consumption API,
   * a {@link TenantAccessAuthorizer}. DEFAULT-DENY and DISTINCT from
   * {@link AiConfig.authorizeAIAccess}: "may use AI" is not "may read everyone's
   * audit trail". Absent means the `/ai/audit` route refuses (an audit trail exposed
   * to the wrong reader is itself a disclosure, so the safe default is deny). Return
   * `false` or throw to deny with a 403.
   */
  authorizeAudit?: TenantAccessSeam
  /**
   * The anomaly watcher: sliding-window guard-trip velocity per
   * `(tenant, principal, guard)`. Absent means the watcher runs with named-constant
   * defaults; set to tune the window/threshold. It is a velocity heuristic on already
   * -tripped guards, never a control itself. See {@link AIAnomalyConfig}.
   */
  anomaly?: AIAnomalyConfig
  /**
   * Optional host delivery hook for an anomaly. Absent means anomalies
   * fan to the host `AuditLogDestinationRegistry` (the same SIEM stream as every other
   * audit signal). Fail-open and fire-and-forget: a throw is swallowed and never
   * reaches the request that tripped the guard.
   */
  onAnomaly?: (anomaly: AIAnomalySummary) => void | Promise<void>
  /**
   * Optional in-process scheduled verify. The RECOMMENDED path is
   * host-owned: `node ace tenant:ai:audit:verify --json || alert` in your own
   * scheduler, zero new code. If you prefer wiring the core scheduler, `schedule` is a
   * VALIDATED cron field (never a source literal); a scheduled verify that finds a
   * break emits `guard.ai_audit_chain_broken` (critical).
   */
  verify?: { schedule?: string }
  /**
   * Make an UNANCHORED verify exit 1.
   *
   * Default `false`, and the default is argued rather than assumed. `tenant:ai:audit:verify`
   * answers one of three verdicts, and `unanchored` means the chain folded cleanly while this
   * deployment holds no anchor to reconcile it against: no `tenant:ai:audit:archive` has run, no
   * replication sink is wired, and no earlier verify wrote its own mark. In that state a truncated
   * tail, a wiped tenant and an empty table are all indistinguishable from an intact chain, which
   * is the state the shipped code reported as success.
   *
   * Exit 1 BY DEFAULT would fire the documented nightly `verify --json || alert` on every
   * deployment that has wired neither rail, and an alert that fires every night is an alert an
   * operator turns off, which costs them the `broken` verdict too. So the relaxed default carries
   * the acknowledgement the house rule requires: the verdict is its own word in the JSON,
   * `guard.ai_audit_unanchored` is emitted on every unanchored run whatever the exit code, and the
   * `ai_audit` doctor check reports the posture. Set this to true once you have wired an anchor,
   * and losing one then becomes an exit code rather than a line somebody has to read.
   */
  requireAnchoredVerify?: boolean
  /**
   * Where the external fan-out to your audit destinations happens relative to the request.
   *
   * `'inline'` (the default) awaits it before the AI request resolves, which is what this package
   * has always done and what the kernel does for its own audit. `'detached'` starts it and does
   * not wait.
   *
   * IT IS A NAMED POSTURE BECAUSE IT USED TO BE A PROPERTY OF WHERE AN `await` SAT, which no
   * reading of the code could tell you and no configuration could change. The panel refuted the
   * framing that an inline await here violates a design principle, since the kernel awaits
   * identically; what was left was that a host with slow destinations had no way to say so. Both
   * postures are fail-OPEN on the fan-out either way: the canonical row is durable before anything
   * is dialled, so a destination failure never fails the request, and it is now COUNTED rather
   * than swallowed (`guard.ai_audit_anchor_failed`).
   */
  anchorMode?: AiAuditAnchorMode
  /**
   * Off-site replication of the audit chain. Absent (the default) leaves the chain
   * durable in this database only, which is where it already was.
   */
  replication?: AIAuditReplicationConfig
}

/**
 * Off-site immutable audit replication: get the chain off the box that can drop its
 * own triggers.
 *
 * HONEST BOUND, and it is the whole reading of this feature. This does not prevent
 * tampering, it moves the evidence. A superuser can still drop the table and the
 * triggers; what changes is that rows up to the last replicated `seq` exist somewhere
 * they cannot reach — and only if your sink genuinely writes to immutable storage,
 * which this library cannot verify and does not claim to. Rows written since the last
 * run are unprotected, and that window is your cron interval. The receipt is whatever
 * your sink returned: stored and reported, never validated.
 *
 * Driven by `tenant:ai:audit:replicate`, never by the request path. There is no
 * synchronous mode and there will not be one: replicating inside a request would make
 * an object-store blip a 503 on every AI call, for no integrity gain over a chain that
 * has already committed.
 */
export interface AIAuditReplicationConfig {
  /**
   * The destination. Absent leaves the command a no-op that says so, rather than a
   * failure: an operator who scheduled the cron before wiring the sink should learn
   * that from the command's own output.
   */
  sink?: AiAuditReplicationSink
}

/**
 * Anomaly-watcher tuning. Both bounds are clamped to named-constant
 * ceilings at boot, so an out-of-range value can never widen the alarm past its cap.
 */
export interface AIAnomalyConfig {
  /** Sliding window (ms) guard trips are counted over. Default 60000, clamped to 3600000. */
  windowMs?: number
  /** Trip count within one window that fires `guard.ai_anomaly`. Default 20, clamped to 10000. */
  threshold?: number
}

/**
 * The content-free summary handed to {@link AIAuditConfig.onAnomaly} and fanned to the
 * host audit destinations on a breach. It names WHAT tripped and HOW OFTEN, never any
 * prompt/response text: `principalHash` is the one-way hash, never a raw principal.
 */
export interface AIAnomalySummary {
  readonly tenantId: string
  readonly principalHash: string | null
  readonly guard: string
  readonly count: number
  readonly windowMs: number
  readonly firstAt: string
  readonly lastAt: string
}

/**
 * Per-operation failure policy for the request-path Redis reads. Each
 * read routes through the kernel `ResilienceService.run` via an injected closure,
 * so a dependency outage degrades by this POLICY rather than an ad-hoc per-call
 * `try/catch`. Every field is optional and defaults to today's semantics exactly,
 * so an absent `resilience` block changes nothing; a `policy` that is neither
 * `'fail-open'` nor `'fail-closed'` is a boot `fail()`.
 */
export interface AIResilienceConfig {
  /** Conversation-memory read. Default `fail-open` (a lost history degrades gracefully, bounded by the TTL). */
  memory?: { policy?: FailurePolicy }
  /** Idempotency lookup / epoch read. Default `fail-open` (a skipped replay is safe; save stays best-effort regardless). */
  idempotency?: { policy?: FailurePolicy }
  /** Per-key rate-limit consume. Default `fail-closed` (a blind cost limiter must not pass; an outage is a 503 `rate_limit_unavailable`). */
  rateLimit?: { policy?: FailurePolicy }
  /**
   * Companion session reads and writes. Default `fail-closed`, which costs nothing
   * here: the whole feature is Redis-resident, so a fail-open branch would pretend
   * to serve a session whose entire state is gone. An outage is a 503
   * `companion_unavailable`.
   */
  companion?: { policy?: FailurePolicy }
}

/**
 * The satellite's own circuit breaker over provider egress, keyed on the credential
 * rather than the tenant. It is enabled by default, because a breaker that ships off is
 * a breaker nobody turns on until after the incident; `volumeThreshold` is what makes
 * that safe, since below it neither arm can trip however bad a small sample looks.
 *
 * This is a DIFFERENT rail from core's `circuitBreaker` block. Core's breaker probes the
 * tenant's Postgres and answers "is this tenant's database alive"; it cannot see an LLM.
 * Both run, and they refuse with different codes so an operator can tell them apart.
 */
export interface AIProviderCircuitConfig {
  /** Master switch. Default true. */
  enabled?: boolean
  /** Sliding window the rates are measured over, in ms. Default 60000, ceiling 600000. */
  windowMs?: number
  /** Observations required in the window before either arm may trip. Default 20. */
  volumeThreshold?: number
  /** Failure fraction that opens the circuit. Default 0.05. Must be between 0 and 1. */
  errorRateThreshold?: number
  /**
   * Time to first fragment above which a call counts as slow, in ms. Default 10000.
   * TTFB rather than total duration: total duration tracks how long the answer is, so a
   * cap on it would open the circuit on a long reply instead of on a sick provider.
   */
  slowTtfbMs?: number
  /** Fraction of the window that must be slow before the latency arm trips. Default 0.5. */
  slowRateThreshold?: number
  /** How long the circuit stays open before admitting one probe, in ms. Default 30000, ceiling 600000. */
  openMs?: number
  /**
   * Allow an open circuit to re-route to another allow-listed provider. Default false.
   *
   * Off by default because a bare retry elsewhere is a residency bypass: the posture, the
   * allow-list and every other gate were evaluated against the provider that was SELECTED.
   * When this is on, a re-route re-enters the whole gate chain from the top against the
   * candidate and is refused if any gate refuses it. Reusing the first provider's verdict
   * for a second provider stays forbidden, with or without this flag.
   *
   * This is the DEPLOYMENT switch. {@link rerouteResolver} narrows it per tenant.
   */
  reroute?: boolean
  /**
   * Whether a given tenant may be re-routed across providers. Consulted only when
   * {@link reroute} is on, and it can only NARROW: absent means every tenant may be,
   * which is what this flag meant before there was a resolver, so no deployment
   * changes behaviour by upgrading.
   *
   * It exists because the two switches answer different questions. The flag is the
   * operator saying the deployment is wired for it; this is the tenant's own
   * contract saying their data may cross to a second vendor, which can mean a second
   * jurisdiction and a price sheet nobody quoted them. One is capability, the other
   * is consent, and an outage is the worst possible moment to be conflating them.
   *
   * A throw, a timeout, or an answer that is not exactly `true` reads as NO. Note
   * what that does and does not cost: it does not refuse the request, it declines to
   * MOVE it. The request goes to the provider it was always going to use, and if
   * that one is genuinely down the breaker answers 503 with a `Retry-After`, which
   * is the honest answer to an outage.
   *
   * @see RerouteResolver
   */
  rerouteResolver?: RerouteResolver
}

/**
 * The per-tenant re-route consent hook. See
 * {@link AIProviderCircuitConfig.rerouteResolver}.
 *
 * Bounded: it is raced against a fixed one-second deadline rather than merely
 * cancelled, because it runs on a path where a provider is already timing out and a
 * resolver that ignores its signal would add its own wait to that one.
 */
export type RerouteResolver = (tenant: TenantModelContract) => boolean | Promise<boolean>

/**
 * What one model costs, in integer micro-units of the operator's accounting currency.
 *
 * Micros rather than cents because input prices run around three millionths of a unit per
 * token, and in cents every ordinary request would round to zero. Integers because the
 * kernel's quota rail floors and its Lua does integer arithmetic, so a fractional price
 * would be silently truncated somewhere further down where nobody would see it.
 *
 * Per THOUSAND tokens, matching how every vendor publishes, so a host transcribes a price
 * sheet rather than deriving from it.
 */
export interface ModelPrice {
  /** Micros per 1000 input (prompt) tokens. */
  readonly inputMicrosPerKToken: number
  /** Micros per 1000 output (completion) tokens. Zero for an embedding model. */
  readonly outputMicrosPerKToken: number
  /** A flat per-request charge, when the vendor has one. Defaults to zero. */
  readonly requestMicros?: number
  /**
   * Pixels per input token for an image, for a model that accepts one.
   *
   * A picture is not priced by its bytes. Every vision vendor charges it
   * GEOMETRICALLY, off `width × height`, so estimating an image from the length
   * of its base64 overshoots by orders of magnitude, and an overshoot is not
   * harmless here: it inflates the reservation and can refuse a tenant on
   * `over_budget` who has not spent anything.
   *
   * It lives with the price rather than in the package because it is a property
   * of the model that changes when the vendor says so, and because I10 allows
   * exactly one place a price comes from. A model that is sent an image and whose
   * price book declares no divisor is refused 402 `cost_price_unknown`: refusing
   * is the only honest answer when the alternative is spending at an unknown rate.
   *
   * Clamped down to {@link MAX_AI_IMAGE_PIXELS_PER_TOKEN}; a larger value
   * under-reserves, and an under-reserve stops recording spend rather than
   * mis-recording it.
   */
  readonly imagePixelsPerToken?: number
}

/**
 * One image format, as the bytes that identify it. A list of clauses rather than
 * a single prefix because a container format needs more than one: WEBP is `RIFF`
 * at offset 0 and `WEBP` at offset 8, and a table that could only hold one prefix
 * would have to either miss it or accept every RIFF file, audio included.
 */
export interface AIImageSignature {
  /** The media type these bytes mean, lower case (`image/avif`). */
  readonly mediaType: string
  /** Every clause must match for the signature to. */
  readonly match: readonly AIImageSignatureClause[]
}

/** One `bytes at offset` clause of an {@link AIImageSignature}. */
export interface AIImageSignatureClause {
  readonly offset: number
  /** Hex bytes (`89504e47`). Case-insensitive; whitespace is ignored. */
  readonly hex: string
}

/**
 * One turn of the host's extraction preamble.
 *
 * Deliberately NOT {@link AIMessage}. An assistant turn in a standing preamble is a
 * fabricated conversation the model is invited to continue, and a `parts` array
 * would make the preamble carry images, which is a picture nobody priced and nobody
 * bounded. Two roles, one string, and the host writes the role itself.
 */
export interface AIExtractPromptTurn {
  readonly role: 'system' | 'user'
  readonly content: string
}

/**
 * Structured output: how an answer with a shape is validated before a host
 * believes it.
 *
 * Absent means the defaults, which are already the safe ones: the shipped
 * JSON-Schema subset checker validates every answer, an invalid one is asked for
 * again once, and a field the schema marks exact must arrive as a string. There
 * is nothing here to switch validation ON, because validation is not optional;
 * what this block does is let a host with its own validator use it, and let a
 * host that knows its documents pay for more attempts than one.
 *
 * Every bound is a default with a hard ceiling, clamped toward strictness in two
 * layers: boot refuses an out-of-range value, and the resolver clamps whatever
 * reaches it.
 */
export interface AIExtractConfig {
  /**
   * The extractions this deployment offers, by name. A request NAMES one; it never
   * carries a schema of its own, and that is the load-bearing half of this design
   * rather than a convenience.
   *
   * A client-supplied schema would be a tenant deciding what the model is forced to
   * answer with, which is the shape of the ask, the size of the answer and the cost
   * of the call, all at once. It would also have to be compiled on the request path,
   * where a deeply nested declaration is a walk somebody else pays for. Declared
   * here, every schema is compiled once, refused at BOOT if it is malformed, and the
   * only thing a request chooses is which of them applies.
   *
   * Absent (or empty) means the extraction route is not mounted at all, for the same
   * reason `/ai/budget` is not mounted without a cost governor: a route whose every
   * answer is "no such schema" is worse than no route.
   *
   * @example
   *   schemas: {
   *     invoice: {
   *       name: 'invoice',
   *       description: 'A supplier invoice',
   *       schema: {
   *         type: 'object',
   *         properties: {
   *           number: { type: 'string' },
   *           // Money travels as a string: JSON.parse rounds a float before any
   *           // validator sees it, and the lost cent is a reconciliation that
   *           // does not balance.
   *           total: { type: 'string', 'x-exact': true },
   *         },
   *         required: ['number', 'total'],
   *       },
   *     },
   *   }
   */
  schemas?: Readonly<Record<string, ExtractSchema>>
  /**
   * The instructions an extraction leads with: document families, formats, the
   * vocabulary a field name means in this business. It is vocabulary, so wave 11
   * already settled where it lives, and the answer was the host. A library that
   * shipped the words "invoice" or "national identity card" would be shipping one
   * country's paperwork to every tenant of every host, and would need a release the
   * day a form changed.
   *
   * It is authored as TURNS rather than as a string, and the host writes each
   * `role` itself, because that is what keeps I4 intact rather than merely
   * unviolated on a technicality. I4 says the satellite never authors a
   * system-role message, so that no value derived from a tenant can become a trusted
   * instruction; splicing a host's own turns is the same thing this package already
   * does with a client's, and `check-ai-invariant-4` stays green with no exemption.
   *
   * The second half of that guarantee is that this is DATA. Not a resolver, not a
   * function of the request, not per-tenant: a static value read at boot, identical
   * for every tenant of this deployment. A per-request preamble would be a supported
   * route for one tenant's document to arrive in the next tenant's instructions, and
   * no amount of care at the call site would make that safe. Boot refuses anything
   * that is not a plain array of turns, and a spec pins that the option can never
   * quietly become callable.
   *
   * Absent means the extraction leads with the schema alone, which works and is
   * simply less accurate.
   */
  prompt?: readonly AIExtractPromptTurn[]
  /**
   * Whether the output DLP detectors also inspect an extraction BODY. Default
   * `false`, and the default is the considered posture rather than an omission.
   *
   * A tenant declared the schema. Asking a model for a tax id and then masking the
   * tax id costs a call and returns nothing usable, so redaction here is a
   * contradiction rather than a defense, and the body ships whole. What is given
   * back in exchange is that the durable record carries field NAMES and confidence
   * and structurally cannot carry values (`summarizeExtraction`).
   *
   * Set it to `true` when a regulator, not a preference, requires every model output
   * to be inspected. The consequence is the obvious one and it is yours to accept:
   * extractions come back masked, which usually means unusable. Either way the
   * choice is visible to a compliance profile through the `extraction.body.dlp`
   * capability, so an obligation can demand this posture or forbid it.
   */
  inspectBody?: boolean
  /**
   * The host's own output validator, for a schema the shipped subset cannot
   * express (a discriminated union of document families, a field whose validity
   * depends on another field). It SUPERSEDES the subset checker, exactly as a
   * tool's `parseInput` does, because a host that has a validator has one.
   *
   * It does not supersede the exactness rule, and cannot: by the time it sees the
   * value, `JSON.parse` has already rounded any number the schema marked exact.
   */
  parseOutput?: OutputParser
  /** Deadline for `parseOutput`, in ms. Default 2000, ceiling 30000. */
  parseTimeoutMs?: number
  /**
   * How many times an invalid answer is asked for again, on top of the first
   * attempt. Default 1, ceiling 3, and zero is a real choice: every re-ask is a
   * whole priced call, so this is a spend knob as much as a quality one.
   */
  maxRepairAttempts?: number
  /**
   * Bound on the raw answer text, applied before it is parsed. Default 32768,
   * ceiling 262144. Larger than the tool-argument bound because an extraction
   * carries the document rather than a handful of arguments.
   */
  maxOutputChars?: number
  /**
   * Says whether an identifier the model read off a document actually exists.
   *
   * Every field a schema marks `x-ref` is looked up through this before the answer
   * ships, and one that does not resolve refuses the extraction (`reference_unresolved`)
   * rather than riding along as a footnote. It is the decidable half of "is this
   * answer true": the host either has that row or does not. Scoring how likely an
   * answer is to be hallucinated is not decidable and is deliberately not shipped.
   *
   * Absent, `x-ref` marks are inert and nothing is looked up. That default is
   * fail-open ON PURPOSE and it is the only one available: without a resolver there
   * is no fact to fail closed against, and refusing every extraction carrying a
   * marked field would punish a host for annotating its schema early.
   */
  resolveReference?: AIReferenceResolver
  /**
   * How many references one answer may carry. Default 16, ceiling 64. An answer
   * over it is refused rather than truncated: resolving a prefix would report that
   * everything resolved about an answer nobody finished checking.
   */
  maxReferences?: number
  /**
   * How many lookups run at once. Default 4, ceiling 16. This is a dial on the load
   * the seam puts on the HOST's database, which is why it is bounded here rather
   * than left to a resolver that would have to bound itself.
   */
  referenceConcurrency?: number
  /**
   * Total deadline for resolving every reference on one answer, in ms. Default 2000,
   * ceiling 30000. Total rather than per-lookup: per-lookup multiplied by the budget
   * is the real worst case, and it is what a client waits through.
   */
  referenceTimeoutMs?: number
  /**
   * Cross-field rules over the whole extracted object.
   *
   * A schema says the answer has a total and three lines; it cannot say the lines
   * add up to the total, and that is the check which catches a model that read a 3
   * as an 8. Each rule declares whether failing it BLOCKS the extraction or is
   * merely recorded, because "the VAT looks wrong" and "the VAT is wrong" are
   * different postures and only the host knows which one it is running.
   *
   * Absent means nothing is cross-checked, which is the same fail-open default the
   * reference resolver has and for the same reason: there is no rule to fail closed
   * against until somebody writes one.
   */
  predicates?: readonly AIFieldPredicate[]
  /**
   * Total deadline for running every applicable rule on one answer, in ms. Default
   * 2000, ceiling 30000. Total rather than per-rule, because per-rule multiplied by
   * the rule count is the real worst case a client waits through.
   */
  predicateTimeoutMs?: number
  /**
   * Which answers a person has to see before they ship.
   *
   * The rules next door judge the answer: does the identifier exist, do the lines add
   * up. These judge nothing about it. They ask a question only you can answer, which
   * is whether a number this size is one your business posts without somebody
   * looking, and no amount of validation will ever speak to that.
   *
   * A rule that fires does not refuse the extraction. The answer is HELD: the
   * response is a `428` carrying the sentence your rule wrote and a signed token, and
   * re-sending the same request with that token in `X-Ai-Extract-Confirmation`
   * returns the answer that was held. The model is not called a second time, so the
   * value a person agreed to is byte-for-byte the value they get, and the extraction
   * is paid for once.
   *
   * Absent means nothing is ever held, which is the same fail-open default the
   * reference resolver and the cross-field rules have, and for the same reason: there
   * is no threshold to hold against until somebody writes one.
   */
  review?: readonly AIExtractReviewRule[]
  /**
   * Total deadline for deciding whether one answer needs a person, in ms. Default
   * 2000, ceiling 30000.
   *
   * Its own number rather than `predicateTimeoutMs`, and the separation is
   * deliberate. A cross-field rule that hangs means the answer could not be checked;
   * a review rule that hangs means nobody knows whether a person is needed. Both
   * refuse, but they are addressed to different people, and one shared deadline would
   * let either failure wear the other's name.
   */
  reviewTimeoutMs?: number
}

/**
 * Image input. Absent means a request carrying a picture is refused, which is
 * fail-closed by omission rather than by a flag: an image costs memory, costs
 * money at a rate the price book has to declare, and carries metadata somebody
 * has to strip, so "the host said nothing" cannot mean "allow it".
 *
 * Present, it does not by itself let an image through. The MODEL still has to
 * declare that it can see, and that declaration comes from the host's model
 * catalog rather than from the provider, because a provider serves models that
 * can and models that cannot.
 *
 * Every bound here is a default with a hard ceiling above it, and every one is
 * clamped toward strictness in two layers: boot refuses an out-of-range value,
 * and the resolver clamps whatever reaches it.
 */
/**
 * What a host declares about the companion device session.
 *
 * The whole feature is off unless `enabled` is true, and off means the routes are
 * never mounted rather than mounted and answering 404: a deployment that has not
 * decided who may hand a document to a session should not be serving the endpoint
 * that accepts one.
 */
export interface AICompanionConfig {
  /**
   * Whether the companion routes are mounted at all. Default false. A host that
   * lists `companion` in `multitenancyAiRoutes({ operations })` and leaves this
   * false gets no route, because the operation list says which surfaces this
   * deployment CAN serve and this says whether it does.
   */
  enabled?: boolean
  /**
   * The host's policy on one phone handoff, run after the token has been burned
   * and the session read, so it is given a session that really exists and the
   * owner it belongs to. Return false to refuse. A hook that throws or overruns
   * its deadline is a refusal, never a 500, the same reading `authorizeAIAccess`
   * already has.
   *
   * Optional in the type and REQUIRED in practice: mounting the companion routes
   * without it, or without `acknowledgeNoCompanionGate`, refuses at boot. The
   * handoff runs outside the membership gate every other AI route sits behind, so
   * a deployment has to say out loud which control replaces it.
   */
  authorizeHandoff?: CompanionHandoffAuthorizer
  /**
   * Acknowledge, explicitly, that the handoff is authorized by the pairing token
   * alone. Only then will the mount proceed without `authorizeHandoff`. It exists
   * so the posture is a written decision rather than an omission nobody noticed.
   */
  acknowledgeNoCompanionGate?: boolean
  /**
   * Media types a payload may be, by DETECTED type. The bytes decide; a declared
   * content type is never believed. Absent or empty accepts every format the
   * package can name from its leading bytes, which is the built-in signature table
   * plus whatever `config.ai.vision.signatures` adds.
   */
  acceptedMediaTypes?: readonly string[]
  /** How long a session stays open, in ms. Default 300000, ceiling 360000. */
  sessionTtlMs?: number
  /**
   * How long the pairing token is spendable, in ms. Default 120000, ceiling
   * 300000, and validated to stay strictly below the resolved session TTL: a token
   * that outlives the session it addresses is a credential for nothing.
   */
  tokenTtlMs?: number
  /** Concurrent companion streams one principal may hold. Default 2, ceiling 8. */
  maxStreamsPerUser?: number
  /** Bytes one payload may carry, before base64. Default 262144, ceiling 1048576. */
  payloadMaxBytes?: number
  /**
   * Per-session rate limit on the phone's POST, as hits per minute. Default 12,
   * ceiling 240.
   *
   * It bounds ONE pairing's retries, and that is all it bounds: the bucket is keyed
   * on the session id the caller presented in a header, so a caller who varies the
   * header gets a fresh bucket. Against an anonymous flood the bound that holds is
   * {@link handoffPerTenantPerMinute}, and this field is the finer-grained one layered
   * over it. The docblock here used to claim it was per-tenant as well as
   * per-session, and until P1 of `14-companion.md` it was enforced by nothing at all.
   *
   * Validated to stay at or below the resolved `handoffPerTenantPerMinute`: a
   * per-session rate above the tenant's own ceiling is a number that can never be
   * reached, which is a configuration an operator should hear about at boot.
   */
  handoffPerMinute?: number
  /**
   * Rate limit on the phone's POST for a whole tenant across every session, as hits
   * per minute. Default 1200, ceiling 60000.
   *
   * THE PRIMARY BOUND ON THE ONLY UNAUTHENTICATED WRITE SURFACE IN THIS PACKAGE, and
   * what makes the token-invalid guard worth alerting on, because an alarm anyone can
   * hold on permanently is not a detection control. Its bucket is keyed on a value no
   * caller supplies, so rotating headers does not escape it.
   *
   * The default is deliberately far above any plausible single-tenant rate. A tight
   * tenant ceiling fails as a warehouse-wide lockout that carries no principal and
   * writes no audit row, so there is nothing to attribute it with afterwards; a loose
   * one fails as bounded Redis traffic. Tighten it knowingly, and read the effective
   * number off the `ai_companion_gate` doctor row.
   */
  handoffPerTenantPerMinute?: number
  /**
   * Attaches per minute one principal may make, as hits per minute. Default 120,
   * ceiling 1200.
   *
   * IT IS NOT A SECOND SPELLING OF {@link maxStreamsPerUser}, and the difference is
   * what it is for. The cap refuses a principal who HOLDS too many streams at once
   * and gives the slot back the moment a stream ends, so a client that opens, hangs
   * up and opens again is never over the cap and is admitted every time, while each
   * admitted attach leaves a session record living out its session TTL. The cap
   * bounds sockets; this bounds the rate at which records are created.
   *
   * Keyed on a MAC over the tenant and the principal, so there is no header to
   * rotate, and the attach route refuses an unidentifiable caller before this
   * bucket is reached. The default is far above what a legitimate desktop produces,
   * reconnects included, because this bound refuses a real person: a tight one shows
   * up as a user who cannot reopen their own companion. Read the effective number
   * off the `ai_companion_bounds` doctor row.
   */
  attachPerUserPerMinute?: number
}

/**
 * The host's decision on one handoff. Named options with a `contractVersion`, so a
 * later field is an addition rather than a break, and an `AbortSignal` because it
 * runs under a deadline: a hook that hangs holds a Redis subscriber and a lease
 * slot for the whole session.
 */
export type CompanionHandoffAuthorizer = (options: {
  readonly contractVersion: 1
  readonly ctx: HttpContext
  readonly tenant: TenantModelContract
  /** The session the token was minted for, already read and verified to exist. */
  readonly sessionId: string
  /** One-way hash of the principal that opened the session, or null. Never the principal. */
  readonly principalHash: string | null
  /** The DETECTED media type, decided from the leading bytes. */
  readonly mediaType: string
  readonly byteLength: number
  readonly signal: AbortSignal
}) => boolean | Promise<boolean>

/**
 * Reading multi-page documents, by contract.
 *
 * The seam is the whole of it: this package does not parse a PDF and is not
 * going to, because doing it well means a parser and a parser is one of the
 * larger attack surfaces a program can choose to own. The host brings whatever
 * it already trusts; the satellite keeps the bounds.
 *
 * Every bound here is a MONEY bound before it is a performance one. A page is
 * prompt, and an image page is priced by area.
 */
export interface AIDocumentsConfig {
  /**
   * The host's document paginator. Without one, a document that is not already
   * an image is refused rather than best-guessed: an unpaginated PDF is a blob
   * this package cannot open, and sending its header to a model would be a paid
   * call whose answer can only be invented.
   */
  paginator?: DocumentPaginator
  /** Bound on pages read from one document. Default 10, ceiling 200. */
  maxPages?: number
  /** Bound on characters of ONE text page. Default 20000, ceiling 200000. */
  maxPageChars?: number
  /** Bound on characters contributed by the whole document. Default 120000, ceiling 2000000. */
  maxDocumentChars?: number
  /** Deadline for the paginator, in ms. Default 15000, ceiling 120000. */
  paginateTimeoutMs?: number
}

export interface AIVisionConfig {
  /**
   * The host's image preparer: resize, re-encode, apply EXIF orientation, strip
   * metadata. Optional. Without one, images are sent as uploaded, which works and
   * is documented to be the number one cause of a bad reading, because a phone
   * stores a photograph sideways with a flag saying which way is up.
   */
  preparer?: ImagePreparer
  /** Deadline for the preparer, in ms. Default 8000, ceiling 60000. */
  prepareTimeoutMs?: number
  /** Bound on one image, in bytes of the original upload. Default 4 MiB, ceiling 16 MiB. */
  maxImageBytes?: number
  /** Bound on images per request. Default 4, ceiling 20. */
  maxImagesPerRequest?: number
  /** Bound on the COMBINED image bytes of one request. Default 8 MiB, ceiling 32 MiB. */
  maxImageBytesPerRequest?: number
  /**
   * Ceiling on ONE image's pixel count, which is the dimension nothing used to bound.
   *
   * M1 of `16-images.md`. There was a resolution FLOOR and no ceiling, so a header declaring
   * `1e9 x 1e9` was admitted and nothing objected, and an image is priced by AREA. Default and
   * ceiling are both 2^32, one more than the largest value a single edge can declare, which is a
   * representability frontier rather than a policy: the policy number is yours and
   * `guard.ai_image_refused` is what tells you it. Set it DOWN off your own p99.
   */
  maxImagePixels?: number
  /**
   * Ceiling on the COMBINED pixel count of one request's images. Default and ceiling 2^33.
   *
   * Separate from the per-image bound for the reason `maxImageBytesPerRequest` already gives: a
   * per-image ceiling with no total admits as many images as the count bound allows, each just
   * under it. Both totals are RUNNING, so the image that crosses is refused as it arrives.
   */
  maxImagePixelsPerRequest?: number
  /**
   * Minimum long edge in pixels for an image to be worth a provider call.
   * Default 512, ceiling 8192. Below it the call would buy a confident answer
   * read off an image too small to contain the answer.
   */
  minImageLongEdgePx?: number
  /**
   * Extra format signatures, checked BEFORE the built-in table. This is how a
   * host accepts a format that did not exist when this library was released
   * (AVIF, JPEG XL, whatever is next) without waiting for a release. It cannot
   * remove a built-in format; which formats a given model actually accepts is
   * the model catalog's answer, not this list's.
   */
  signatures?: readonly AIImageSignature[]
  /**
   * The models this host declares can see, by exact id. A request carrying images
   * against any other model is refused 403, and an empty or absent list means no
   * model can, which is the fail-closed default: sending a picture to a model that
   * cannot read one buys a confident answer read off nothing.
   *
   * It lives here rather than in the library because the answer changes every time
   * a vendor publishes a model, and a table shipped in a release is wrong the week
   * after it ships. Adding a vision model is a host config change, never a version
   * of this package. When the model catalog arrives it answers this question with
   * everything else it knows about a model, and this list stays as the pre-catalog
   * form of the same declaration.
   */
  models?: readonly string[]
}

/**
 * The shared answer cache: one tenant's answer, served to the next person who asks
 * the same question.
 *
 * READ THIS BEFORE TURNING IT ON. Every other cache in this package hands a caller
 * back their OWN earlier answer. This one hands them somebody else's, and that is not
 * a detail of the implementation, it is the entire saving. Two consequences follow and
 * neither is avoidable by being careful:
 *
 *  - A stale answer is served to a paying customer for as long as {@link ttlMs}. The
 *    corpus can change, a document can be deleted, a price can move; nothing in the
 *    window notices.
 *  - It is the one place where guessing happens on the request path, which the rest of
 *    this package refuses to do. The guess is narrow (byte-identical asks only) and is
 *    fenced by a proof that the request is principal-invariant, but it is a guess.
 *
 * What makes it safe enough to offer at all is that the fence is STRUCTURAL rather
 * than remembered. A request is only shared when it carries no retrieval ask, no
 * session, no tool loop and no confirmation token, because each of those makes the
 * answer depend on WHO asked; and an architectural spec asserts that every field of
 * the request body has been classified one way or the other, so a field added later
 * cannot widen the cache by being overlooked. See `gateway/semantic_cache.ts`.
 *
 * Erasure is inherited rather than bolted on: entries live in the tenant's idempotency
 * keyspace under the rotatable epoch segment, and every purge path (tenant, user,
 * source, lifecycle) already rotates that epoch as its FIRST step, fail-closed. A
 * per-user erasure therefore drops the whole tenant's shared cache, which is the
 * correct trade: a shared entry cannot be attributed to one person, so the only honest
 * erasure is all of it.
 */
export interface AiSemanticCacheConfig {
  /**
   * Turn the shared cache on. REQUIRED with no default, on purpose.
   *
   * Every other optional block in this config treats presence as intent, and that is
   * right for a block that only tunes something. This one changes who may receive
   * whose answer, so writing the block must not be enough: a host that added it to set
   * a TTL, or copied it from an example, has said nothing about whether it wants
   * answer sharing. The boot check refuses a block that does not say.
   */
  enabled: boolean
  /**
   * How long a shared answer stays servable, in ms. Default 120000, ceiling 300000,
   * and under the package-wide residual bound of six minutes that the docs publish.
   *
   * This is the staleness window, stated plainly: for this long, a question whose
   * right answer has changed will keep being answered the old way.
   */
  ttlMs?: number
  /**
   * How near two questions must be for one to be answered with the other's answer, as
   * a COSINE DISTANCE ceiling. Absent turns the similarity tier off entirely, and there
   * is no default.
   *
   * The number is the same quantity `/ai/retrieve` reports as `distance` on every match
   * it returns: 0 is the same direction, 1 is unrelated, 2 is opposite. So the way to
   * choose it is to put your own questions through retrieval and look at what the
   * distances actually are for your embedding model and your corpus, rather than to
   * copy one out of a document written against somebody else's.
   *
   * There is no default because a default would be this package guessing how differently
   * two people can word the same question, which depends on the embedding model you
   * picked and on what your product does when the guess is wrong. Enabling the cache
   * without this is a complete configuration: you get answer sharing for asks that are
   * byte-identical, and nothing is ever answered with a reply written for a different
   * question.
   *
   * Bounded strictly between 0 and 1, and the upper bound is geometry rather than
   * taste: at a distance of 1 two vectors are orthogonal, which for text embeddings
   * means the two questions have nothing to do with each other, so a ceiling there or
   * above would make whichever question was asked first the answer to all the rest.
   */
  maxDistance?: number
  /**
   * How many recent questions one tenant's similarity index remembers. Default 24.
   *
   * A bounded ring: the oldest is forgotten when a new one arrives. Raising it widens
   * what a near hit can find and costs bytes read out of Redis and vectors compared on
   * every miss. Boot refuses a value whose index would not fit the store's entry cap at
   * your embedding dimension, with the arithmetic in the message, rather than letting
   * the ring quietly stop being written on the day it fills up.
   */
  maxIndexEntries?: number

  /**
   * Accept that a wired `redactOutput` or injection `classifier` is CALLER-INVARIANT, so answer
   * sharing stays on for this deployment.
   *
   * R4 (D13-I4). This module's whole eligibility test is whether an answer can differ between two
   * callers who sent identical bytes, and until R4 that question was asked of the request body
   * alone. It was blind to the response pipeline: a shared replay returns BEFORE the per-request
   * output gate and before the input guard, so a `redactOutput` that masked a field for one
   * caller does not run on the bytes handed to the next, and a `classifier` that blocked one
   * caller's turn is skipped for the other. The bytes handed over are another principal's answer.
   *
   * The package cannot prove a host hook is caller-invariant, so the default refuses to share
   * when either is wired, and an operator who KNOWS their hook does not read the caller says so
   * here. The documented example hook is caller-invariant, so a deployment following the docs
   * sets this once. The cost of leaving it unset is a hit-rate regression and never a wrong
   * answer, which is the direction to be wrong in.
   *
   * It is NOT a blanket acknowledgement of caller variance: the other nine hooks the derivation
   * finds are classified in `AI_CALLER_VARYING_HOOK_VERDICTS`, and the ones that can vary an
   * answer are refused by a rung this flag does not reach.
   */
  acknowledgeCallerInvariantRedaction?: boolean
}

/**
 * The host's price book, and the only place a price ever comes from.
 *
 * The library ships no vendor price table and never will. A bundled one is wrong the week
 * a vendor changes a tier, wrong for every negotiated contract, and wrong for every BYOK
 * deployment, and being wrong here means enforcing a budget against a number nobody chose.
 * So the host owns it, this is how it is asked, and a source scan
 * (`check-ai-no-baked-pricing.mjs`) proves no price literal crept into the package.
 *
 * Returning `null` for a model is a fail-CLOSED refusal (402 `cost_price_unknown`), not a
 * free pass. An unpriced model is one whose spend cannot be metered, and admitting it
 * would put unbounded, invisible spend outside the very budget this block exists to be.
 * A throw and a malformed return are the same refusal, for the same reason.
 */
export type ModelPriceResolver = (
  tenant: TenantModelContract,
  lookup: { readonly provider: string; readonly model: string },
  /**
   * The deadline this lookup is being raced against.
   *
   * REQUIRED, and that is Q6's whole compile-time half. A field required at construction, applied
   * to a function parameter: a call site must supply non-optional arguments, so both
   * `cost.priceBook(` sites in `cost_gate.ts` stopped compiling until a signal was in scope, which
   * is what threaded it through `resolveModelPriceVerdict`, the router's `priceVerdict` seam and
   * `reserveForOffload`. Racing was opt-in before this, by remembering to add a `*TimeoutMs` field,
   * and three separate findings each claimed to be the only unraced host seam in the package.
   *
   * Adding a parameter to a function TYPE is backward compatible: a host's existing two-argument
   * implementation still satisfies this signature, so nothing a host wrote stops compiling. What a
   * host gains is the ability to abandon its own work when the deadline fires.
   *
   * **Honest limit, stated where a host reads it**: racing frees the request, the connection and
   * the liveness handle. It cannot stop code already running, so a price book that ignores this
   * signal and blocks still occupies whatever it occupies inside the host's own process.
   * `host_deadline.ts`'s docblock says the same thing one layer in.
   */
  deadline: { readonly signal: AbortSignal }
) => ModelPrice | null | Promise<ModelPrice | null>

/**
 * The currency cost governor. Absent means inert, byte-for-byte today: no estimate,
 * no cost reservation, no headers, and the `aiTokens` rail keeps being the only cap.
 *
 * Present, it adds a second quota (`aiCostMicros`) on the kernel's existing
 * reserve/settle/release rails, so the currency budget inherits the fail-closed reserve,
 * the per-plan limit, `plans.operatorCeiling`, the Redis Lua atomicity and the
 * reservation TTL without a second ledger to keep consistent. Budget it in
 * `config.plans` exactly like any other quota.
 *
 * The library never names a currency and never converts one. {@link currency} is an
 * opaque label printed in a metric, an audit row and the doctor report; every number
 * beside it is in micros of whatever the operator decided that label means.
 */
export interface AICostConfig {
  /** The host price book. Required: a governor with no prices would enforce nothing. */
  priceBook: ModelPriceResolver
  /**
   * The operator's accounting currency as a short opaque label ('USD', 'MAD', 'credits').
   * Printed, never parsed, never converted. Required, because a budget in an unnamed unit
   * is a number nobody can act on.
   */
  currency: string
  /**
   * Hard per-request ceiling in micros, checked against the worst-case estimate BEFORE
   * anything is reserved. Absent means no per-request cap and the tenant budget is the
   * only stop. This is the knob that bounds a single runaway request rather than a day of
   * them.
   */
  maxRequestMicros?: number
  /**
   * How long the price book has to answer, in milliseconds. Defaults to
   * {@link DEFAULT_AI_PRICE_BOOK_TIMEOUT_MS} and is capped at
   * {@link MAX_AI_PRICE_BOOK_TIMEOUT_MS}.
   *
   * The wait is raced rather than delegated, so a price book that ignores its `AbortSignal` still
   * cannot hold the request open. This number is what a request pays before anything has been
   * chosen, reserved or dialled, and it is paid again for each candidate the router's budget filter
   * probes.
   */
  priceBookTimeoutMs?: number
  /**
   * Fraction of the tenant's budget past which responses carry a warning header and the
   * soft-threshold counter increments. Default 0.8. It refuses nothing, ever: it exists so
   * a surprise 402 becomes a warned one.
   */
  softThresholdRatio?: number
  /**
   * Characters per token for the input-side estimate. Defaults to (and is capped at)
   * {@link MAX_AI_CHARS_PER_TOKEN}, and a larger value is a boot abort rather than a
   * clamp: a bigger divisor under-reserves, `settle` clamps to the reservation, and the
   * result is spend that silently stops being recorded. Lower it to be more conservative.
   */
  charsPerTokenEstimate?: number
  /**
   * Explicit acknowledgement that the cost governor runs with NO `aiCostMicros` budget
   * (no per-plan limit and no `plans.operatorCeiling.aiCostMicros`), so the currency
   * reserve is inert and only the per-request cap applies. Without it, that combination is
   * a boot abort, matching {@link AiConfig.acknowledgeUnbudgetedAiTokens} exactly: wiring
   * a governor and then leaving it unbudgeted is almost always an oversight, and the one
   * time it is deliberate the operator can say so in writing.
   */
  acknowledgeUnbudgeted?: boolean
}

/**
 * One task this deployment offers, and what it demands of a model.
 *
 * The task vocabulary is the host's because an accounting product's tasks and a
 * legal product's tasks have nothing in common, and a closed enumeration in a
 * library is a list every deployment has to work around. The library never
 * interprets these names: it matches what a task requires against what the
 * catalog claims, by string equality, so a host's two halves have to agree with
 * each other rather than with us.
 */
export interface AITaskDeclaration {
  /**
   * Capabilities a model must declare to serve this task. A model missing any of
   * them is not a candidate, before anything is ranked, priced or dialed.
   *
   * Absent or empty is a real declaration and means the task narrows nothing: it
   * exists so a request can NAME what it is doing, which is worth having on its
   * own because the name lands in the audit trail.
   */
  requires?: readonly AiModelCapability[]
}

/**
 * The host-owned model catalog: which models this deployment has and what each
 * one can do.
 *
 * The same constitution as the price book, for the same reason. The library
 * ships no model table and never will: a bundled one is wrong the week a vendor
 * publishes, wrong for every preview a customer is on, and wrong for every local
 * model somebody runs under a name they chose themselves. Being wrong here is not
 * cosmetic, because it decides which model gets a tenant's document. So the host
 * owns it, {@link AIModelsConfig.catalog} is how it is asked, and a source scan
 * (`check-ai-no-baked-models.mjs`) proves no model name crept into the package
 * for us to maintain, beyond each provider's own overridable default.
 *
 * Absent, behaviour is what it was before this block existed: the provider
 * allow-list decides, a request runs against the provider's `defaultModel`, and
 * nothing is routed by capability. That is the fail-closed default in the sense
 * that matters, since routing that never happens cannot route wrong.
 */
export interface AIModelsConfig {
  /**
   * The catalog resolver. Required: a models block with no catalog would be a
   * router with nothing to rank.
   */
  catalog: ModelCatalogResolver
  /**
   * The tasks this deployment offers, by name.
   *
   * A request declares which one it is, and a name that is not here is refused
   * rather than quietly run as the general default: a request that asked for
   * something specific and got the general answer comes back looking like an
   * answer, which is the worst shape a wrong route can take. A typo in a client's
   * task name is the likeliest way that happens.
   *
   * A task named after an operation (`chat`, `extract`, `embedding`, `retrieval`)
   * is how a host states what EVERY request of that kind needs, since that is the
   * name a request with no task of its own resolves to.
   */
  tasks?: Readonly<Record<string, AITaskDeclaration>>
  /**
   * How long the resolver has to answer, in milliseconds. Defaults to
   * {@link DEFAULT_AI_MODEL_CATALOG_TIMEOUT_MS} and is capped at
   * {@link MAX_AI_MODEL_CATALOG_TIMEOUT_MS}.
   *
   * The wait is raced rather than delegated, so a resolver that ignores its
   * `AbortSignal` still cannot hold the request open. This number is what a
   * request pays before anything has been chosen, reserved or dialed.
   */
  resolverTimeoutMs?: number
  /**
   * How the router ranks the models that survived its filters. See
   * {@link AIModelRouteConfig}.
   */
  route?: AIModelRouteConfig
}

/**
 * The comparator, declared rather than weighted.
 *
 * There is one option because there is one decision to make, and it is which
 * tie-breaks to apply and in what order. The design this replaced took a weighted
 * sum over benchmark scores shipped in the library; both halves of that are
 * refused, and the reasoning is on {@link AiRouteCriterion}.
 */
export interface AIModelRouteConfig {
  /**
   * The tie-breaks, in the order they are applied. Defaults to `['preference']`,
   * which ranks by the order of the catalog itself and nothing else: the only
   * default that is not this package having an opinion about which model a
   * deployment should prefer.
   *
   * Catalog order is appended as the final tie-break whatever this says, so the
   * ranking is a total order and two identical requests choose the same model.
   */
  order?: readonly AiRouteCriterion[]
}

/**
 * A host callback declared as an object with a `run` method.
 *
 * The composed abort signal is the LAST argument, always, so a host that wants to pass it down to
 * its own database driver has it and a host that does not care writes a shorter parameter list and
 * stays assignable.
 */
export interface HostSeamRunner<A extends readonly unknown[], R> {
  /** The callback. Its last argument is the composed abort signal, which this package appends. */
  readonly run: (...args: [...A, AbortSignal]) => R | Promise<R>
}

/** The same callback written as a plain function, which is what every host writes today. */
export type HostSeamFunction<A extends readonly unknown[], R> = (
  ...args: [...A, AbortSignal]
) => R | Promise<R>

/**
 * A host callback this package executes.
 *
 * W4 of `design/ai-rebuild/05-egress.md`: a host callback is not a callable value. This is a union
 * whose arms are not all callable, and a union like that cannot be called, so `await
 * resolver(tenant)` is a compile error at every site the compiler can find. The ONE place a seam is
 * invoked is `invokeSeam` in `runtime/host_seam.ts`, reached only through `callHostSeam`, which
 * composes the request's signal with this seam's deadline, hands the result to the callback and
 * races the wait against it.
 *
 * The function arm is not a shim nobody reads. It is what keeps the field assignable from exactly
 * what a host writes today while making it non-callable here, and `invokeSeam` is its reader. A host
 * that would rather name its seam writes `hostSeam(fn)` or its own `{ run }` object.
 *
 * `A` is what the CALLER supplies. The signal is appended by `callHostSeam` and is never the
 * caller's to pass, which is what stops a site inventing one.
 */
export type HostSeam<A extends readonly unknown[], R> =
  | HostSeamRunner<A, R>
  | HostSeamFunction<A, R>

/**
 * Name a plain function as a seam.
 *
 * Published for a host that would rather declare one, and used by this package's own doubles. It is
 * deliberately not applied by `defineAiConfig`: both arms are read at the one invocation site, so
 * normalising at authoring time would buy nothing and would leave a host who never came through
 * that helper with a field this package could not run.
 */
export function hostSeam<A extends readonly unknown[], R>(
  run: HostSeamFunction<A, R>
): HostSeamRunner<A, R> {
  return { run }
}

/**
 * An access authorizer, as a seam: "may this caller do this at all", asked of the host.
 *
 * Three fields carry it, {@link AiConfig.authorizeAIAccess}, {@link AIAuditConfig.authorizeAudit}
 * and {@link AIEmbeddingConfig.authorizeIngestion}, and before W4 all three were awaited bare at
 * three sites in one file. They are the same type asked the same question about the same caller at
 * the same point in a request, so they share one deadline,
 * `config.ai.accessAuthorizerTimeoutMs`, rather than three fields that are three chances to tune
 * one of them into a hole.
 *
 * Additive: a function of the kernel's `TenantAccessAuthorizer` shape, `(ctx, tenant) => boolean`,
 * is assignable to this, and the third parameter is the composed abort signal for a host that
 * wants it.
 */
export type TenantAccessSeam = HostSeam<[HttpContext, TenantModelContract], boolean>

/**
 * A tenant's data-residency posture, resolved per tenant. Either
 * `local-only` (no remote egress: every provider and embedding backend whose
 * effective endpoint is not loopback is refused) or an explicit per-tenant
 * provider allow-list that narrows the global {@link AiConfig.allowedProviders}.
 * A discriminated union so the intent is explicit and exhaustive.
 */
export type ResidencyPosture =
  | { readonly mode: 'local-only' }
  | { readonly allowedProviders: readonly AIProviderName[] }

/**
 * The per-tenant residency hook, enforced at request time BEFORE any
 * cost: on chat provider selection AND on embedding egress (embed / retrieve,
 * which have no other provider choke point). It is fail-closed (mirrors
 * {@link RetrievalFilter}): a throw or a malformed return refuses remote egress
 * with a 403 `residency_denied`. Absent means residency is unconstrained (the global
 * allow-list still applies). Provider identity is checked, not endpoint
 * geography: a documented honest limit (a BYOK `baseUrl` is the host's to place).
 *
 * Since W4 it is the FUNCTION ARM of {@link AiConfig.residency}'s seam, which is additive: a
 * resolver written `(tenant) => posture` is still exactly what it was, and the second parameter is
 * the composed abort signal, offered so a resolver that queries a database can hand it down. The
 * signal fires on client disconnect, on the request's own deadline and on
 * `config.ai.residencyResolverTimeoutMs`, and the wait is raced against it rather than delegated to
 * it, so a resolver that ignores it cannot hold the request.
 */
export type ResidencyResolver = HostSeamFunction<[TenantModelContract], ResidencyPosture>

/**
 * The residency hook as {@link AiConfig.residency} declares it: either a {@link ResidencyResolver}
 * or an object naming one.
 *
 * It is not callable, which is the mechanism. Before W4 the resolver was awaited bare at three
 * sites, once per provider candidate on a chat re-route, so one request asked the host's database
 * up to three times, a flaky resolver was three chances at a 403 and a hung one held the request
 * before a model had been chosen. `callHostSeam` is the only door and it both memoizes and races.
 */
export type ResidencySeam = HostSeam<[TenantModelContract], ResidencyPosture>

/**
 * An optional host hook to redact or transform the model's streamed output, as
 * host-owned defense-in-depth (a corporate DLP / PII-redaction policy, say).
 * Called per streamed chat fragment AFTER the mandatory output size bound, with the
 * request context, the resolved tenant, and the fragment's text; return the
 * (possibly redacted) text, or `null` to abort the stream.
 *
 * It is **never the isolation control**: the tenant-pure context and the output
 * bound are the guarantee. A redactor cannot detect a leak that the tenant-pure
 * context already makes impossible, and it does not substitute for tenant
 * isolation. It is sync on purpose (async per-token DLP would kill streaming
 * latency). A throwing or non-string-returning redactor fails closed (aborts the
 * stream), so unredacted bytes are never emitted. The redacted bytes are what
 * the client receives AND what is cached for idempotent replay and persisted to
 * conversation memory.
 *
 * `chunk` is the sliding inspection window, not the bare fragment: it carries up
 * to `outputDlp.overlapChars` characters of already-emitted output in front of
 * the new text, so a pattern split across two fragments is visible here. Return
 * the whole window, rewritten or not. Rewriting the leading overlap region means
 * rewriting bytes already on the wire, which aborts the stream rather than emit
 * half a redaction; a redactor that leaves already-masked text alone never
 * reaches that edge.
 */
export type RedactOutput = (
  ctx: HttpContext,
  tenant: TenantModelContract,
  chunk: string
) => string | null

/**
 * The built-in output-inspection block. Absent means no built-in detector runs
 * and the output side behaves as it did: the mandatory byte bound, plus the host
 * `redactOutput` hook if one is wired.
 *
 * This is not a DLP product and does not pretend to be one. Five decidable
 * patterns are not "PII detection": names, addresses, dates of birth and
 * locale-specific identifiers are not detected and will not be, because none of
 * them is decidable by a checksum or a structural parse and a pattern that
 * merely looks plausible is theater. PHI is out of scope by principle rather
 * than by oversight. What this block does is catch five things that can be
 * decided, across the fragment seam that the per-fragment gate could never see.
 */
export interface AIOutputDlpConfig {
  /**
   * Which built-in detectors run. Opt-in by naming: an absent or empty list runs
   * none. Every entry is validated against the closed vocabulary at boot, so a
   * typo aborts the deploy instead of silently disabling a control. See
   * `AI_DLP_DETECTORS`.
   */
  detectors: readonly AiDlpDetector[]
  /**
   * What a match does. `'block'` (the default) aborts the stream; `'mask'`
   * replaces the match with a fixed token; `'observe'` only counts it.
   *
   * `'observe'` is the documented rollout mode: turn the detectors on, watch the
   * `ai_output_dlp_total` counters against your own corpus for a week, then
   * enforce. `'mask'` changes what the client, the idempotency cache and
   * conversation memory all see, and none of the three unspends the provider
   * tokens the model already produced.
   */
  onMatch?: AiDlpAction
  /**
   * How many characters of already-emitted output the inspection window carries
   * into the next fragment. Default `DEFAULT_AI_OUTPUT_OVERLAP_CHARS` (256),
   * ceiling `MAX_AI_OUTPUT_OVERLAP_CHARS` (4096). Also governs the window around
   * the host `redactOutput` hook, so it applies whenever either inspector runs.
   *
   * The bound is honest about what it buys: a pattern spread wider than the
   * overlap still evades, and raising the number raises the per-fragment re-scan
   * cost rather than the guarantee.
   */
  overlapChars?: number
}

/**
 * A verdict from a host {@link InjectionClassifier}. `block` refuses the request
 * with a 400 `injection_detected`; `allow` proceeds. `reason` is a short, log-safe
 * string for the operator, NEVER echoed to the client (a refusal must not teach an
 * attacker what tripped it).
 */
export interface InjectionVerdict {
  readonly action: 'allow' | 'block'
  readonly reason?: string
}

/**
 * The INPUT-side prompt-injection detection seam (LLM01), symmetric to
 * {@link RedactOutput} on the output side. A host plugs in its own semantic policy
 * (a corporate classifier, a hosted moderation endpoint, a fine-tuned guard model);
 * the package ships NO bundled regex ruleset as a default, because a pattern wall
 * masquerading as protection is the theater the design rejects.
 *
 * It is **never the isolation control**: the boundary is structural role separation
 * plus the invariant that nothing cross-tenant is ever in the context, which holds
 * whether the classifier ran, passed, failed, or was never configured. So it runs on
 * INPUT before any spend and CAN be `async` at zero streaming-latency cost (the
 * deliberate contrast with the sync, per-fragment `RedactOutput`), and its own error
 * is fail-OPEN by default: an input detector's outage cannot cause a leak, so denying
 * every request when a moderation endpoint has a bad minute is availability damage for
 * no security gain. A host whose threat model prefers the stricter coupling sets
 * {@link AIInjectionConfig.onError} to `'closed'`.
 *
 * ## IT IS A SEAM AND NOT A CALLABLE VALUE, SINCE B4
 *
 * B4 of `13-config-boot.md` (D10-I4), and the repair is NOT the one that invariant describes. B4
 * asks for a required `readonly signal: AbortSignal` on the third argument object, so that
 * `classifier(ctx, tenant, { text, origin })` stops compiling until a signal is in scope. That was
 * the strongest construct available when the invariant was written and the tree has since shipped a
 * stronger one: W4 of `05-egress.md` landed {@link HostSeam}, a union whose arms are not all
 * callable, so `await classifier(...)` is a compile error at every site the compiler can find
 * rather than at the sites that forgot a property. The ONE place a seam is invoked is `invokeSeam`
 * in `runtime/host_seam.ts`, reached only through `callHostSeam`, which composes the request's
 * signal with this seam's deadline, hands the composed signal to the callback and races the wait
 * against it.
 *
 * `A` is `[HttpContext, TenantModelContract, InjectionInput]` and the signal is appended by
 * `callHostSeam`, never by a caller, which is what stops a site inventing one. Additive for every
 * host: a plain `(ctx, tenant, input) => verdict` is assignable to the function arm, and a host
 * that wants the signal writes a fourth parameter.
 */
export type InjectionClassifier = HostSeam<
  [
    HttpContext,
    TenantModelContract,
    { readonly text: string; readonly origin: 'user' | 'retrieved' | 'tool' },
  ],
  InjectionVerdict
>

/**
 * The optional injection block. Absent means the structural boundary is the
 * only defense (the correct, no-theater default); the `ai_injection` doctor check
 * reports whichever posture is live.
 */
export interface AIInjectionConfig {
  /** The host semantic classifier. Absent ⇒ no semantic detection (structural boundary only). */
  classifier?: InjectionClassifier
  /**
   * Fail posture when the classifier itself throws or returns a malformed verdict.
   * Default `'open'` (the classifier is NOT the boundary, so its outage must not deny
   * traffic). `'closed'` couples availability to the detector, knowingly.
   */
  onError?: 'open' | 'closed'
  /**
   * How long one classifier call may take before the gate gives up on it and applies
   * {@link onError}.
   *
   * B4 of `13-config-boot.md`. THIS FIELD IS WHAT MAKES THE LINE ABOVE REACHABLE, which is the
   * whole of its argument. `onError` is a two-valued answer to a failure domain that had three
   * members and could only ever observe two of them: a classifier that THREW and one that returned
   * a malformed verdict both reached the fail posture, and one that never settled reached nothing
   * at all, because no code in this package ever decided it had failed. So the documented
   * fail-open promise, that a moderation outage must not deny traffic, was false for the outage
   * shape most likely to happen to a hosted endpoint.
   *
   * Default {@link DEFAULT_AI_INJECTION_CLASSIFIER_TIMEOUT_MS}, clamped at boot to
   * {@link MAX_AI_INJECTION_CLASSIFIER_TIMEOUT_MS}. Fail-closed at boot for a value out of range,
   * and fail-open at request time when the deadline passes, which is the posture
   * {@link onError} names and is unchanged: what changes is that a timeout now REACHES that
   * decision instead of being an unbounded wait.
   */
  classifierTimeoutMs?: number
  /**
   * Also run the classifier over the assembled retrieved-context block (`origin:
   * 'retrieved'`). Default false: the structural fence + `user`-role separation
   * already contain retrieved content as data, so this is opt-in extra latency.
   */
  scanRetrieved?: boolean
}

/**
 * How {@link AIToolsConfig.authorizeTool} scopes a single tool call. A
 * discriminated union so the intent is explicit and exhaustive: `deny` refuses the
 * call, `allow` runs it, and an `allow` may carry a `filter` that narrows WHAT the
 * tool may see (handed to the handler as {@link ToolContext.filter}, e.g. a
 * per-user row scope). Fail-closed everywhere it is consumed: an absent hook or an
 * invalid return is a deny unless the host opts into
 * {@link AIToolsConfig.acknowledgeUnauthorizedTools}. Mirrors {@link RetrievalScope}.
 */
export type ToolScope =
  | { readonly kind: 'allow'; readonly filter?: Record<string, unknown> }
  | { readonly kind: 'deny' }

/**
 * The context a tool handler runs in. `tenant` and `ctx` are the request's
 * resolved tenant and HTTP context; the handler runs INSIDE `tenancy.run(tenant)`
 * (so a `TenantBaseModel` query hits the right schema) with the active scope
 * re-asserted first, so a tool cannot query another tenant. `signal`
 * aborts on client disconnect, the request deadline, OR the per-tool timeout.
 * `filter` is the optional narrowing returned by `authorizeTool`.
 */
export interface ToolContext {
  readonly tenant: TenantModelContract
  readonly ctx: HttpContext
  readonly signal: AbortSignal
  readonly filter?: Record<string, unknown>
  /**
   * Present only for a confirmed action tool: a stable key for
   * THIS effect, derived from the confirmation that authorized it. The satellite
   * already fences the effect at most once, so a handler needs this only when its
   * own downstream (a payment provider, an external API) wants an idempotency key
   * of its own. Never present for a read tool.
   */
  readonly idempotencyKey?: string
}

/**
 * A tool the host makes available to the model. Extends the wire-facing
 * {@link AIToolDefinition} (name / description / inputSchema / mode) with the
 * server-side executable surface: the `handler`, an optional per-tool
 * `requiresConfirmation` (action tools), and an optional host
 * `parseInput` validator (e.g. a vine schema, the app's OWN dependency, never the
 * satellite's) that supersedes the shipped JSON-Schema-subset checker. `mode:
 * 'action'` marks a mutating tool, a hard-gated capability refused until it is
 * explicitly enabled and confirmed; read tools are the zero-config default.
 */
export interface AIToolHostDefinition extends AIToolDefinition {
  readonly handler: (args: Record<string, unknown>, context: ToolContext) => Promise<unknown>
  /**
   * Require the human confirmation for this action tool. `true` or absent, both meaning
   * required, and meaningless for a read tool.
   *
   * `false` IS NOT SPELLABLE, and the type says so rather than a docblock. It was declared
   * `boolean` and refused at runtime, so a host could write it, typecheck clean, boot clean
   * and meet a 403 on the first call. The reason it is refused has not changed and is worth
   * keeping here: the at-most-once fence is keyed by the confirmation token's own MAC, and
   * what makes that correct is the token's random nonce, one token for one effect. An
   * auto-executing action has no token, so no nonce, and nothing is left to key a fence by
   * that behaves. Keyed by the arguments, a deliberate repeat of the same action would be
   * indistinguishable from a retry and would vanish; keyed by anything fresh per call, it is
   * not a fence at all.
   *
   * A host with no types still reaches the runtime refusal in `actionRefusalFor`, and the
   * boot validator refuses an explicit `false` by name, so all three doors say the same
   * thing.
   */
  readonly requiresConfirmation?: true
  /**
   * Render the one line a human reads before confirming this action. MANDATORY for
   * `mode: 'action'`: a tool without it is refused, per tool, rather than shipped
   * with a weaker default.
   *
   * The reason is security, not ergonomics. The human's decision is only as good as
   * what they are shown, so if the model wrote that text an injection could author
   * its own confirmation prompt and the whole flow becomes a rubber stamp. This
   * runs on the host's side of the boundary, over the VALIDATED arguments, so no
   * model prose can reach it. Return something a person can actually judge
   * ("Cancel booking BK-1042 for Ana Ruiz, refunding 450 MAD"), and remember it is
   * shown to that user: it may name their own data but must not carry anything they
   * should not see. Bounded to {@link AI_TOOL_ARGS_SUMMARY_MAX_CHARS}.
   */
  readonly summarizeArgs?: (args: Record<string, unknown>) => string
  /**
   * The host's own validator for this tool's arguments, superseding the shipped
   * JSON-Schema-subset checker. Runs over the parsed, prototype-safe arguments and returns
   * the value the handler is given, or `undefined` to accept the input as it stands.
   *
   * SYNCHRONOUS, AND THE TYPE SAYS SO SINCE D4-I8. It was declared `=> unknown`, and
   * `Promise<T>` is `unknown`, so an `async` validator typechecked, ran, and handed a promise
   * to a runtime check that accepts any object: the promise had no own enumerable keys, so the
   * sanitizer answered `{}` and THE HANDLER RAN WITH NO ARGUMENTS. The guide had said async was
   * unsupported; prose was the only control. Returning `Record<string, unknown> | undefined`
   * makes an `async` implementation a compile error, `Promise` being a declared interface with
   * no implicit index signature, while a plain sync return still compiles.
   *
   * The return is admitted by `admitHostParsedArgs` and never repaired: a promise, an array, a
   * non-plain object at any depth and a prototype-polluting key are each refused by name.
   */
  readonly parseInput?: (raw: unknown) => Record<string, unknown> | undefined
}

/** Resolve the tools available to THIS request (per-tenant default-deny). Absent ⇒ the static registry, or none. */
export type AIToolResolver = (
  ctx: HttpContext,
  tenant: TenantModelContract
) => AIToolHostDefinition[] | Promise<AIToolHostDefinition[]>

/** The per-tool authorization hook, mirroring {@link RetrievalFilter}. Fail-closed (throw / invalid ⇒ deny). */
export type AIToolAuthorizer = (
  ctx: HttpContext,
  tenant: TenantModelContract,
  toolName: string
) => ToolScope | Promise<ToolScope>

/**
 * The tool / function-calling block, present when a host opts into
 * tool calling. Default-deny throughout: with no `registry`/`resolveTools` the
 * model is offered no tools; with tools present but no `authorizeTool` and no
 * `acknowledgeUnauthorizedTools`, every tool call is refused. Action (mutating)
 * tools are OFF behind `actionTools.enabled`, and even switched on they need a
 * per-tool `authorizeTool` allow, a host-authored `summarizeArgs`, a resolvable
 * principal and a human confirmation. Every `max*`/`*Ms` bound is a named-constant
 * default, clamped to a hard ceiling.
 */
export interface AIToolsConfig {
  /** A static tool registry. Combined with `resolveTools` when both are present. */
  registry?: AIToolHostDefinition[]
  /** Per-request, per-tenant tool resolution (default-deny). Absent ⇒ the static registry, or none. */
  resolveTools?: AIToolResolver
  /** The per-tool authorization hook. Absent ⇒ deny unless `acknowledgeUnauthorizedTools`. */
  authorizeTool?: AIToolAuthorizer
  /** Opt into running READ tools with NO `authorizeTool` wired (tenant isolation still holds). Ignored by action tools. */
  acknowledgeUnauthorizedTools?: boolean
  /**
   * The action-tool kill-switch. Default OFF: every `mode: 'action'` tool is
   * unadvertised and refused, however it is registered. One flag turns all writes
   * off.
   *
   * HONEST LIMIT: this is static app config read at boot, so flipping it needs a
   * restart. There is no hot global off. A host that wants a runtime, per-tenant
   * lever (a feature flag killing mutations for one company) wires it in its own
   * `resolveTools` or `authorizeTool`, which are consulted per request.
   */
  actionTools?: { enabled?: boolean }
  /** Max provider rounds. Default 4, clamped to 8. */
  maxRounds?: number
  /** Max tool calls executed per round. Default 4, clamped to 8. */
  maxToolsPerRound?: number
  /** Max total tool calls across one request. Default and hard cap 16. */
  maxToolCallsPerRequest?: number
  /** Per-tool execution deadline in ms. Default 5000, clamped to 30000. */
  toolTimeoutMs?: number
  /** Max characters of a fenced tool result. Default 4000, clamped to 16000. */
  maxToolResultChars?: number
  /** Max characters of a tool call's raw arguments (bounded before JSON.parse). Default 8000, clamped to 16000. */
  maxToolArgsChars?: number
  /** Max concurrent in-flight streams admitting a tool loop, per tenant. Default 8, clamped to 32. */
  maxConcurrentPerTenant?: number
  /** Surface tool-call arguments in the client `tool_call` notice. Default false (name + id only). */
  surfaceToolArgs?: boolean
}

/**
 * AI satellite config. Opt-in via `--with=ai` and declaring `config.ai`.
 * Provider-agnostic: allow-list the providers a tenant may use, fill in the
 * matching per-provider block, and pick a default. Every value is optional with
 * a named-constant default except the allow-list and the blocks a provider
 * needs, so nothing streaming-related is hardcoded.
 */
export interface AiConfig {
  /**
   * A named set of blocks, expanded by `defineAiConfig` into exactly those blocks
   * and then removed, so nothing past this file knows a preset was involved.
   *
   * Anything written explicitly wins, field by field: the preset fills only what
   * was left out, so adding a preset to a config that already says something can
   * never change what it said. Absent, the behaviour is exactly today's.
   *
   * The expansion happens at authoring time, which means it only happens through
   * `defineAiConfig`. Written into a bare object literal it aborts the boot with a
   * message saying so, rather than sitting there naming controls that are off.
   *
   * See {@link AI_PRESETS} for what each name activates, published as a table in
   * the configuration reference.
   */
  preset?: AiPreset
  /**
   * The default provider when a tenant does not override it. Defaults to
   * `'claude'`. The effective default must appear in `allowedProviders`.
   */
  defaultProvider?: AIProviderName
  /**
   * The per-tenant default-deny allow-list. A provider is selectable only
   * if it is listed here; a newly registered provider is never auto-enabled.
   * Required and non-empty when `config.ai` is present.
   */
  allowedProviders: AIProviderName[]
  /** Claude (Anthropic Messages) provider config. Required when `claude` is allow-listed. */
  claude?: AIProviderConfig
  /** DeepSeek (OpenAI-compatible) provider config. Required when `deepseek` is allow-listed. */
  deepseek?: AIProviderConfig
  /** Kimi / Moonshot (OpenAI-compatible) provider config. Required when `kimi` is allow-listed. */
  kimi?: AIProviderConfig
  /** The vector store / embedding block. Present when the host opts into embeddings. */
  embedding?: AIEmbeddingConfig
  /** The retrieval / RAG block. Present when the host opts into similarity search over the vector store. */
  retrieval?: AIRetrievalConfig
  /** The conversation memory block. Present when the host opts into per-(tenant,user,session) chat history. */
  memory?: AIMemoryConfig
  /** SSE heartbeat interval in ms. Default 15000. Must stay below any upstream proxy idle timeout. */
  heartbeatMs?: number
  /** Response deadline in ms for a streamed call. The composed abort fires at the deadline. */
  timeoutMs?: number
  /** Default per-request output token cap when a request omits `maxTokens`. Becomes the reservation worst case. */
  maxTokens?: number
  /**
   * The AI membership gate, mirroring core's `authorizeTenantAccess`
   * contract: called by the gateway after tenant resolution and the host's
   * auth middleware, with the request context and the resolved tenant.
   * Return `false` or throw to deny with a 403. Unlike the core hook, which
   * only warns when unset, `multitenancyAiRoutes` REFUSES TO MOUNT without
   * this hook unless {@link acknowledgeNoMembershipGate} is explicitly true:
   * AI routes are tenant-scoped and cost-bearing, so default-deny.
   */
  authorizeAIAccess?: TenantAccessSeam
  /**
   * Explicit acknowledgement that the host mounts AI routes WITHOUT a
   * membership gate (its own middleware chain is the only access control).
   * Mounting logs a warning and the `ai_membership_gate` doctor check keeps
   * reporting the posture, so the opt-out stays visible to operators.
   */
  acknowledgeNoMembershipGate?: boolean
  /**
   * Resolve the authenticated principal an idempotent replay may be shared
   * with. Defaults to the host's `@adonisjs/auth` user id when present. A
   * request with no resolvable principal gets NO idempotency (a cached
   * response must never be shareable across unknown callers).
   *
   * MUST return a STABLE, immutable per-user id (a primary key, not a mutable
   * email): idempotency, audit attribution AND conversation memory all bind to
   * it. A change correctly orphans that principal's memory, bounded by the memory
   * TTL, so a mutable value silently loses history.
   */
  resolvePrincipal?: (ctx: HttpContext) => string | number | null | undefined
  /**
   * How long a completed response stays replayable under its
   * `Idempotency-Key`, in ms. Default 60000. Short on purpose: the cache
   * exists to absorb client retries, not to be a response store.
   */
  idempotencyTtlMs?: number
  /**
   * The shared answer cache, addressed by a digest of the ask rather than by a
   * client's `Idempotency-Key`. Absent means off, byte-for-byte as before it existed.
   * See {@link AiSemanticCacheConfig}, and read its docblock before enabling it: this
   * is the one feature here that can hand a customer an answer computed for somebody
   * else.
   */
  semanticCache?: AiSemanticCacheConfig
  /**
   * Upper bound on the combined `messages[].content` length of one request,
   * in characters. Default 32000. A request over the bound is rejected with
   * a 400 before any reservation or provider call.
   */
  maxPromptChars?: number
  /**
   * Per-tenant, per-provider-key request rate limit (the denial-of-wallet
   * threat). When set, each streamed request consumes one hit against
   * `ext:ai:<op>:<tenant>:<keyFingerprint>`; over `limit` in `windowSeconds` is
   * a 429, and a limiter-backend outage is a fail-closed 503. Absent leaves the
   * `aiTokens` cost reserve as the only cap. This is a DIFFERENT rail from the
   * per-plan `aiTokens` budget in `config.plans`: a request rate, not a token
   * spend. A replay served from cache does not consume it.
   */
  rateLimit?: { limit: number; windowSeconds: number }
  /**
   * Explicit acknowledgement that the AI endpoint runs WITHOUT an `aiTokens`
   * budget (no per-plan `limits.aiTokens` and no `plans.operatorCeiling.aiTokens`),
   * so the kernel's cost reserve is inert and the endpoint is unmetered. Silences
   * the boot warning; the `ai_budget` doctor check still reports the accepted
   * risk. A dynamic per-tenant budget (via `plans.getPlan` / `tenant_plans`) is
   * invisible to the static boot check and does not need this.
   */
  acknowledgeUnbudgetedAiTokens?: boolean
  /**
   * Opt into tenant-wide retrieval when no `config.ai.retrieval.retrievalFilter`
   * (per-user document ACL) is wired. Retrieval is fail-closed (mirrors the
   * membership mount gate): without a hook AND without this flag, every `/ai/retrieve` and
   * RAG chat is refused with a 403 `retrieval_denied`. Setting this to `true`
   * ENABLES retrieval and accepts that every user of a tenant can retrieve that
   * tenant's ENTIRE corpus; the `ai_retrieval_gate` doctor check then reports the
   * accepted posture (info) instead of the refused one (warn). Tenant isolation
   * is unaffected: this is about intra-tenant, per-user document
   * authorization, which is the host's job.
   */
  acknowledgeUnscopedRetrieval?: boolean
  /**
   * Accept that `semanticCache.maxDistance` is set while there is no embedding backend to use it.
   *
   * The similarity tier only runs when `config.ai.embedding` is present, because a shared answer
   * is found by comparing vectors and there is nothing to produce one without it. So a distance
   * set with no embedding block is a number this package validates, clamps, stores, documents and
   * reads nowhere, which is the severest pattern in the config domain and the reason B2 refuses
   * the pair at boot.
   *
   * Setting this to `true` says the posture is deliberate, which is a real case: a host staging an
   * embedding rollout can write the distance it intends to use before the backend exists. The
   * `ai_semantic_cache` doctor check then reports the accepted posture (info) rather than the
   * unacknowledged one, so a tier that is off stays on an operator's radar instead of living in a
   * config file nobody reads.
   *
   * It changes nothing about what is cached. With no embedding block the exact tier is all there
   * is, which is what every deployment had before the similarity tier existed.
   */
  acknowledgeInertSimilarityTier?: boolean

  /**
   * Accept that `tenant:ai:purge` may record an erasure with NO operator attribution.
   *
   * The command attributes an erasure to `--actor`, falling back to the OS username. When
   * neither is available, which is an ordinary container with no passwd entry, the purge
   * **warns and proceeds**: refusing a lawful Article 17 erasure because nobody can be
   * named is worse than recording one without a name. Setting this to `true` says that is
   * simply true of this deployment and silences the warning; the
   * `guard.ai_purge_unattributed` guard and its counter fire either way, so the posture is
   * never invisible, and the `ai_purge_attribution` doctor check reports the accepted
   * posture (info) rather than the unacknowledged one (warn).
   *
   * It does not change WHAT is erased, only what the audit row can say about who asked.
   */
  acknowledgeUnattributedPurge?: boolean
  /**
   * Accept that this deployment's idempotency store has no shared tier, so `local-only` is as
   * shared as its fleet gets.
   *
   * D9-I1 made the fail-closed write real for the first time. Until it landed, a durable write
   * resolved whether or not the shared layer took it, because the kernel's cache swallows a remote
   * fault when it has a local layer to fall back on, so a host whose Redis was down went on handing
   * out holds that lived in one process. That is now detected and refused, and the cost lands on
   * real deployments: a single-pod installation that gets a working hold today gets a 503 whenever
   * Redis blips, and a host with no cache peer at all cannot complete an AI response-cache purge.
   *
   * Setting this to `true` says the deployment really is one process, so a value kept locally IS
   * visible to everything serving this tenant. **It admits `local-only` and never `unknown`**: the
   * first means the bytes are here and the shared layer refused them, which on one pod is a true
   * statement about the whole fleet, while the second means the write could not be accounted for
   * anywhere and no deployment shape makes that safe. The `ai_idempotency_shared_tier` doctor check
   * reports the accepted posture (info) rather than the unacknowledged one, so it stays on the
   * operator's radar instead of living in a config file nobody reads at three in the morning.
   *
   * **Not host-tunable in the sense that matters**: it changes nothing about what is stored or for
   * how long. It is an assertion about the deployment's shape, and a host that sets it while running
   * four pods gets back exactly the defect this rail closed, with nothing able to tell.
   */
  acknowledgeSinglePodIdempotency?: boolean
  /** The append-only audit block. On by default; set `enabled: false` to opt out. */
  audit?: AIAuditConfig
  /**
   * Per-operation failure policy for the request-path Redis reads. Absent ⇒ today's
   * semantics exactly (memory / idempotency fail-open, rate-limit fail-closed). See
   * {@link AIResilienceConfig}.
   */
  resilience?: AIResilienceConfig
  /**
   * The provider-health circuit over LLM and embedding egress, keyed on the credential.
   * On by default; absent means the defaults. See {@link AIProviderCircuitConfig}.
   */
  providerCircuit?: AIProviderCircuitConfig
  /**
   * Model endpoints this deployment runs itself, exempted from the pin's
   * public-address requirement. Absent means every AI egress stays pinned exactly
   * as it is today, so a deployment that dials vendors changes in no way. See
   * {@link AISelfHostedConfig}.
   */
  selfHosted?: AISelfHostedConfig
  /**
   * The currency cost governor: a pre-flight estimate, a per-request cap and a
   * per-tenant currency budget on the kernel's quota rails. Absent means inert,
   * byte-for-byte today. See {@link AICostConfig}.
   */
  cost?: AICostConfig
  /**
   * The tool / function-calling block. Present when the host opts into
   * letting the model call server-defined tools. Default-deny; see {@link AIToolsConfig}.
   */
  tools?: AIToolsConfig
  /**
   * Image input: the bounds a picture has to pass and the host seam that prepares
   * one. Absent means the whole rail is off and a request carrying an image is
   * refused, which is the fail-closed default: a host that has not thought about
   * pictures has not decided how big one may be, how many may arrive, or who
   * strips their metadata. See {@link AIVisionConfig}.
   */
  vision?: AIVisionConfig
  /** Multi-page documents, read through the host's paginator. See {@link AIDocumentsConfig}. */
  documents?: AIDocumentsConfig
  /**
   * Structured output: the host's own validator, the deadline it runs under, and
   * how many times an invalid answer is asked for again. Absent means the
   * defaults, which already validate every answer against its schema. See
   * {@link AIExtractConfig}.
   */
  extract?: AIExtractConfig
  /**
   * The companion device session: a phone contributes one payload to a session a
   * desktop already has open, over SSE plus Redis pub/sub. Absent means the routes
   * are never mounted, which is the fail-closed default for the only surface in
   * this package a request can reach without the host's auth chain. See
   * {@link AICompanionConfig}.
   */
  companion?: AICompanionConfig
  /**
   * The host-owned model catalog. Declares which models this deployment has,
   * what each one can do, and where each one is in its life, so that adding a
   * model is a change to your config rather than a version of this package.
   * Absent means no capability routing at all, which is what every deployment
   * did before this block existed. See {@link AIModelsConfig}.
   */
  models?: AIModelsConfig
  /**
   * Per-tenant data residency / no-train posture. When set, a request
   * whose selected provider (chat) or embedding backend (embed / retrieve) is
   * outside the tenant's posture is refused with a 403 `residency_denied` before
   * any reservation. See {@link ResidencyResolver}.
   */
  residency?: ResidencySeam
  /**
   * Deadline in ms for the {@link residency} seam. Default 2000, must be a positive
   * integer <= 30000.
   *
   * The resolver is host code asked before anything is reserved or dialled, and the wait is RACED
   * against this rather than only cancelled at it, because a callback that ignores a signal keeps
   * the request for as long as it likes. A fired deadline is the same `residency_denied` 403 a
   * throwing resolver already produces, with `resolver_timeout` in the guard metadata rather than
   * `resolver_error`, so an operator can tell a slow rail from a broken one.
   */
  residencyResolverTimeoutMs?: number
  /**
   * Deadline in ms for the three {@link TenantAccessSeam} authorizers. Default 2000, must be a
   * positive integer <= 30000.
   *
   * One field for three seams, for the reason {@link TenantAccessSeam} gives. A fired deadline is
   * the same 403 a throwing authorizer already produces, which is default-deny in both cases.
   */
  accessAuthorizerTimeoutMs?: number
  /**
   * The regulation-as-data policy engine. Host-supplied, effective-dated regulatory
   * profiles are evaluated at the same egress choke points residency uses, and are
   * also joined to the library's capability attestations to GENERATE the compliance
   * matrix, so adding a country or a norm is configuration rather than a library
   * release. Absent means inert, byte-for-byte today.
   *
   * Neither engine can widen the other: an egress is permitted only when residency
   * AND policy both permit it. See {@link AIComplianceConfig}.
   */
  compliance?: AIComplianceConfig
  /**
   * Optional host output-redaction hook (defense-in-depth, NEVER the isolation
   * control). Redacts or aborts each streamed chat fragment after the mandatory
   * output bound; the redacted bytes are what the client receives AND what is
   * cached for idempotent replay and persisted to conversation memory. See
   * {@link RedactOutput}.
   */
  redactOutput?: RedactOutput
  /**
   * The built-in output detectors and the sliding inspection window they run in.
   * Absent means no built-in detector runs. See {@link AIOutputDlpConfig}.
   */
  outputDlp?: AIOutputDlpConfig
  /**
   * Optional INPUT-side prompt-injection detection (LLM01), defense-in-depth
   * and NEVER the isolation control (structural role separation plus a tenant-pure context is). A host
   * classifier's `block` verdict refuses the request with a 400 `injection_detected`
   * before any spend; its own error is fail-open by default. See {@link AIInjectionConfig}.
   */
  injection?: AIInjectionConfig
  /**
   * Per-BATCH `statement_timeout` (ms) for the batched compliance purge. Bounds a
   * single lock-blocked or runaway delete batch so it fails cleanly and the loop
   * retries; it is NOT a wall clock on the whole erasure (an erasure must run to
   * completion). Default: the connection default (no per-batch timeout). Must be
   * a positive integer <= 600000.
   */
  purgeStatementTimeoutMs?: number
}

/**
 * Augment core's open `SatelliteConfigRegistry` so `getConfig().ai` (and any
 * `MultitenancyConfig` consumer) is typed wherever the AI satellite is imported.
 * The augmentation lives in this package's compilation only, so core, which
 * never imports the AI satellite, keeps an `ai`-free public type. Mirrors the
 * billing / reporting satellites.
 */
declare module '@adonisjs-lasagna/sol/types' {
  interface SatelliteConfigRegistry {
    /** Optional AI satellite. See {@link AiConfig}. */
    ai?: AiConfig
  }
}

/**
 * The host's `config/multitenancy.ts` shape with the `ai` block present. Mirrors
 * `MultitenancyConfigWithBilling` so every config-bearing satellite exposes the
 * same authoring surface.
 */
export type MultitenancyConfigWithAi = MultitenancyConfig & { ai?: AiConfig }

/**
 * The helper for authoring the `ai` block of `config/multitenancy.ts`: IDE
 * autocomplete and type-checking at the call site, same as `defineConfig` in core.
 *
 * It is not an identity, and that is the one thing worth knowing about it. It
 * expands `preset` into the blocks that name stands for and drops the key, which
 * makes this the single place a preset becomes real. A host that writes `preset`
 * into a bare object literal without coming through here does not get a quietly
 * unhardened deployment; it gets a boot that refuses, because the surviving key is
 * the evidence.
 *
 * Without a `preset` it returns the very object it was handed, so a host that
 * never asks for one pays nothing at all.
 */
export function defineAiConfig(config: AiConfig): AiConfig {
  return resolveAiPreset(config)
}

/**
 * Identity helpers for the four things a host writes OUT OF LINE.
 *
 * The line between these four and the config blocks that did not get one is a
 * property of the type system rather than taste. TypeScript's excess-property
 * check already catches a typo in an object literal written directly inside
 * `defineAiConfig`, so a helper wrapping `config.ai.cost` would repeat, at the
 * cost of an import, a diagnostic the host already gets on the same line. That
 * check is lost only when the value is assembled somewhere with no contextual
 * type: an array element, a Record value, the constant a resolver returns. Those
 * are these four, and for the blocks that genuinely are authored in a variable the
 * answer is an exported type to annotate it with, which is why several ship
 * alongside this.
 */
export function defineRegulatoryProfile(profile: RegulatoryProfile): RegulatoryProfile {
  return profile
}

/**
 * One obligation, the level below a profile. Ships with
 * {@link defineRegulatoryProfile} rather than instead of it: splitting a
 * two-level authoring shape into one helper and one annotation is the seam a
 * reader trips over.
 */
export function defineObligation(obligation: Obligation): Obligation {
  return obligation
}

/**
 * The catalog a {@link ModelCatalogResolver} returns. Not a config path at all,
 * which is why the plan's `defineAiModelCatalog` matched no type: what a host
 * writes by hand is the constant its resolver hands back, and it is handed back
 * from a function body where nothing contextually types it.
 */
export function defineModelCatalog(catalog: ModelCatalog): ModelCatalog {
  return catalog
}

/**
 * One extraction schema. `config.ai.extract.schemas` is a Record, so an entry
 * assembled in a variable and then referenced by key gets no freshness check;
 * written inline it does, and then this changes nothing.
 */
export function defineExtractSchema(schema: ExtractSchema): ExtractSchema {
  return schema
}
