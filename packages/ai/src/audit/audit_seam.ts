import { createHash } from 'node:crypto'

/**
 * The gateway's audit seam: the ONE attribution point every choke point routes
 * through. The real append-only audit is live: the `Pg*AuditSink`
 * implementations in `audit_sinks.ts` map each frozen event onto the hash-chained,
 * DB-trigger-immutable, fail-closed `AiAuditWriter`. The no-op defaults below remain
 * only as the audit-DISABLED fallback (a host that set `config.ai.audit.enabled =
 * false`), never the shipped default when audit is on.
 *
 * The field set is pinned by a spec (exact key set): adding a field is a
 * reviewed decision, and neither prompt nor response content can ever slip in
 * silently. `principalHash` is a one-way SHA-256 of the principal, so the
 * event attributes without storing an identifier that GDPR erasure would have
 * to chase into the immutable store.
 */
export interface AiGatewayAuditEvent {
  readonly tenantId: string
  readonly principalHash: string | null
  readonly provider: string | null
  readonly model: string | null
  /**
   * `intent` is the durable pre-flight row, written fail-closed BEFORE the
   * provider is dialed: no intent on disk, no egress. `replayed` is the row an
   * idempotent cache hit writes; it performs no egress, so it has no intent to
   * pair with, but the client did receive an answer and that belongs on the
   * record. Without it, Wave 6's replay and Wave 15's intent rows would combine
   * into a blind spot neither closes alone.
   *
   * `shared_replay` is the semantic cache's hit, and it is a SEPARATE outcome from
   * `replayed` rather than a flag on it because the two differ in the one way an
   * investigation cares about. A `replayed` row says a caller received their own
   * earlier answer to their own earlier question. A `shared_replay` row says they
   * received an answer computed for SOMEBODY ELSE. That is the difference between a
   * retry and a disclosure, and "who was served whose answer" is not a question
   * anybody should have to reconstruct by joining a boolean to a timestamp. Folding
   * it into `replayed` would have made the one failure mode this feature can have
   * unqueryable in the only store that keeps a record of it.
   *
   * `near_replay` splits off `shared_replay` on exactly the same argument, one level
   * down. A `shared_replay` row says the caller received somebody else's answer to the
   * question they asked. A `near_replay` row says they received somebody else's answer
   * to a DIFFERENT question that the deployment's distance ceiling judged close enough.
   * Those are different claims to have to defend, and the second is the one a regulator
   * or a customer asks about, so it is a value to filter on rather than a property of
   * the cache's configuration that somebody has to go and reconstruct.
   *
   * All three are new VALUES in an existing column, never a new column, so
   * `canonicalAuditFields` stays byte-identical and the hash chain over old rows still
   * verifies. That is the same move `held_for_review` made.
   */
  readonly outcome:
    | 'intent'
    | 'completed'
    | 'aborted'
    | 'failed_preflight'
    | 'replayed'
    | 'shared_replay'
    | 'near_replay'
  readonly reason: string | null
  readonly tokensSettled: number
  readonly fragments: number
  readonly idempotentReplay: boolean
  readonly occurredAt: string
  /**
   * What the provider reported it actually ran, when it reported anything. Null on
   * an intent row (nothing has answered yet) and null for a provider that says
   * nothing. Non-PII: a vendor model identifier, never content.
   */
  readonly modelVersion: string | null
  /** Wall-clock milliseconds. Null on an intent row, which is written before the clock starts. */
  readonly latencyMs: number | null
  /**
   * What the currency cost governor estimated this call at, in micros of the operator's
   * accounting currency, and what it settled at. Both null when the governor is not
   * configured, which is a different statement from zero: null means "not metered", zero
   * means "metered, at nothing".
   *
   * Required rather than optional, like `modelVersion` and `latencyMs` beside them: a call
   * site that forgets one would silently record an unpriced request, and the whole reason
   * both numbers are here is that the GAP between them is the evidence the estimator is
   * calibrated. An estimate with no actual to compare it to proves nothing.
   */
  readonly estimatedCostMicros: number | null
  readonly actualCostMicros: number | null
}

export interface AiGatewayAuditSink {
  append(event: AiGatewayAuditEvent): Promise<void> | void
}

/** The audit-disabled fallback sink: used only when `config.ai.audit.enabled` is false. */
export const noopAuditSink: AiGatewayAuditSink = {
  append: () => {},
}

/**
 * The embed choke point's attribution event. A PARALLEL event, not an
 * extension of {@link AiGatewayAuditEvent}, whose field set is frozen by its own
 * spec: an embed has no stream fragments, and it carries a `dimension` and an
 * `embeddingsCount` the chat event does not. Every field is non-PII:
 * `actorHash` and `sourceHash` are one-way SHA-256, never the raw principal or
 * document key, and neither the embedded text nor a vector ever appears.
 */
export interface AiEmbeddingAuditEvent {
  readonly tenantId: string
  readonly actorHash: string | null
  readonly model: string | null
  readonly dimension: number
  readonly embeddingsCount: number
  readonly tokens: number
  readonly sourceHash: string | null
  /** `intent` is the durable pre-flight row written before the embedding egress. */
  readonly outcome: 'intent' | 'completed' | 'failed_preflight'
  readonly reason: string | null
  readonly occurredAt: string
  /** Wall-clock milliseconds. Null on an intent row. */
  readonly latencyMs: number | null
}

export interface AiEmbeddingAuditSink {
  append(event: AiEmbeddingAuditEvent): Promise<void> | void
}

/** The audit-disabled fallback embed sink (live: PgEmbeddingAuditSink). */
export const noopEmbeddingAuditSink: AiEmbeddingAuditSink = {
  append: () => {},
}

/**
 * The retrieval choke point's attribution event. A PARALLEL event, not
 * an extension of the chat/embed ones, frozen by its own spec: a retrieval has no
 * stream fragments and no stored rows, but it carries a `matchCount` the others
 * do not. Every field is non-PII: `actorHash` is a one-way SHA-256, and
 * neither the query text, a returned document, nor a vector ever appears.
 */
export interface AiRetrievalAuditEvent {
  readonly tenantId: string
  readonly actorHash: string | null
  readonly model: string | null
  /** How many matches the search returned (never the matches themselves). */
  readonly matchCount: number
  /** Provider-reported tokens settled for the query embed. */
  readonly tokens: number
  /** `intent` is the durable pre-flight row written before the query-embed egress. */
  readonly outcome: 'intent' | 'completed' | 'failed_preflight'
  readonly reason: string | null
  readonly occurredAt: string
  /** Wall-clock milliseconds. Null on an intent row. */
  readonly latencyMs: number | null
}

export interface AiRetrievalAuditSink {
  append(event: AiRetrievalAuditEvent): Promise<void> | void
}

/** The audit-disabled fallback retrieval sink (live: PgRetrievalAuditSink). */
export const noopRetrievalAuditSink: AiRetrievalAuditSink = {
  append: () => {},
}

/**
 * The extraction choke point's attribution event. A PARALLEL event, not an
 * extension of the others, frozen by its own spec.
 *
 * It is the one place the trade at the heart of an extraction is written down. The
 * answer is NOT redacted by output DLP, because a tenant declared the schema and
 * masking the field it asked for costs a call and returns nothing usable. What is
 * given back for that is this row: it says which of the declared fields were
 * answered, and it is structurally unable to say what any of them said. `schemaHash`
 * is a one-way SHA-256 of the schema NAME, which is host vocabulary rather than
 * tenant content, hashed anyway so every hashed column of the shared row means the
 * same thing.
 *
 * `attempts` is here because each re-ask is a whole priced call, so a row reporting
 * one number of tokens across three attempts would read as a mysteriously expensive
 * extraction rather than an obviously repaired one.
 */
export interface AiExtractionAuditEvent {
  readonly tenantId: string
  readonly principalHash: string | null
  readonly provider: string | null
  readonly model: string | null
  /** One-way SHA-256 of the declared schema's name. Never the document, never a field. */
  readonly schemaHash: string | null
  /** `intent` is the durable pre-flight row written before the extraction egress. */
  readonly outcome: 'intent' | 'completed' | 'failed_preflight' | 'replayed' | 'held_for_review'
  readonly reason: string | null
  readonly tokens: number
  /** Model calls this extraction took, including the first. Every one of them was priced. */
  readonly attempts: number
  /** How many leaf fields the HOST'S schema declares. Never a key the model invented. */
  readonly fieldsDeclared: number
  /** How many of those the answer carried something for. Presence, never content. */
  readonly fieldsAnswered: number
  readonly idempotentReplay: boolean
  readonly occurredAt: string
  readonly modelVersion: string | null
  /** Wall-clock milliseconds. Null on an intent row. */
  readonly latencyMs: number | null
  readonly estimatedCostMicros: number | null
  readonly actualCostMicros: number | null
  /**
   * How this object came to be what it is, as JSON, or null when there is nothing to
   * say or the account would not fit.
   *
   * Which fields were filled, how sure anything was, which rules were applied and
   * which identifiers were checked. Structurally unable to carry a value: every path
   * comes from the host's schema, every name from the host's config, and everything
   * else is a boolean or a number. See `derivation_trace.ts` for why the raw model
   * output is deliberately not here.
   */
  readonly derivation: string | null
}

export interface AiExtractionAuditSink {
  append(event: AiExtractionAuditEvent): Promise<void> | void
}

/** The audit-disabled fallback extraction sink (live: PgExtractionAuditSink). */
export const noopExtractionAuditSink: AiExtractionAuditSink = {
  append: () => {},
}

/**
 * The tool-execution choke point's attribution event. A PARALLEL event,
 * not an extension of the chat/embed/retrieval ones, frozen by its own spec: a tool
 * call carries a `toolName`, a `mode`, and the loop `round` the others do not. Every
 * field is non-PII: `principalHash` is a one-way SHA-256, `toolName`/`mode`/
 * `round` are the tool identity and loop position, and NEITHER the model-generated
 * arguments NOR the tool's result ever appears (both are bounded/fenced elsewhere and
 * never audited). The `outcome` distinguishes a refusal (`denied`) from a handler
 * failure (`failed`/`error`), with the precise code in `reason`.
 */
export interface AiToolAuditEvent {
  readonly tenantId: string
  readonly principalHash: string | null
  /** The invoked tool's registered name (never its arguments). */
  readonly toolName: string
  readonly mode: 'read' | 'action'
  /**
   * `intent` is the action-tool row written BEFORE the effect, and it is
   * the only outcome that is not a result. A read tool audits best-effort after,
   * because losing the record of a read costs a log line; a mutation that ran with
   * no durable record of intent is one nobody can account for, so the write comes
   * first and fails closed. An `intent` with no later `completed` or `failed` is
   * exactly what a crashed mid-effect looks like, which is the point.
   *
   * This is the pattern Wave 15 generalized to chat, embed and retrieve. It used
   * to persist as `aborted` with a marker reason, because the shared row had only
   * three outcomes; now that `intent` is first-class on the row, it lands as
   * itself and the marker reason is redundant rather than load-bearing.
   */
  /**
   * `unknown` is new in D4-I5 and it is the only member that claims nothing. A handler the
   * composed signal aborted mid-flight may have landed its effect, so `failed` would be a
   * durable record asserting more than the code knows, in the one direction that costs money:
   * the human who reads it retries the mutation. Adding a member is source-compatible for a
   * host that only reads this field, and a host that switches exhaustively gets the compile
   * error, which is the correct notification rather than a surprise at runtime.
   */
  /**
   * `challenged` is new in T10 and it closes a hole wider than T10. A challenge is the
   * moment a human is ASKED to authorize an effect, and until now the durable chain
   * recorded nothing about it: `plan` returned the challenge and the loop emitted the
   * frame with no row written, so the one question an auditor most wants to ask of a
   * human-in-the-loop system, how many times was a person asked and about what, had no
   * answer. It also carries the arm T10 adds, a re-challenge of a settled claim, which
   * discloses a recorded result to the principal and so must leave a trace; without it
   * the alternative arms were silence, or an `intent` row with no `completed` after it,
   * which is bit-for-bit the signature this package defines as "the process died
   * mid-effect, the effect state is UNKNOWN". `reason` is what tells the two apart.
   */
  readonly outcome:
    | 'intent'
    | 'completed'
    | 'denied'
    | 'failed'
    | 'error'
    | 'unknown'
    | 'challenged'
  /** The refusal / failure code (e.g. 'tool_denied', 'tool_execution_failed'), never a result value. */
  readonly reason: string | null
  /** The 1-based tool-loop round this call ran in. */
  readonly round: number
  /** LLM tokens the tool itself consumed (0 for a plain data tool; generation is metered by chat). */
  readonly tokens: number
  readonly occurredAt: string
  /** Handler wall-clock milliseconds. Null on the intent row, written before the handler runs. */
  readonly latencyMs: number | null
}

export interface AiToolAuditSink {
  append(event: AiToolAuditEvent): Promise<void> | void
}

/** The audit-disabled fallback tool-audit sink (live: PgToolAuditSink). */
export const noopToolAuditSink: AiToolAuditSink = {
  append: () => {},
}

/**
 * The companion handoff's attribution event.
 *
 * It exists because the whole feature lives in Redis under a TTL measured in
 * minutes. Without a row, "my scan never arrived" has no answer at all once that TTL
 * has passed: no session, no payload, and nothing to say whether a phone ever posted.
 * Three rows tell the three stories apart, correlated by `sessionHash`, and the
 * absence of a handoff row is itself the answer when the phone never posted.
 *
 * Every field is non-PII. `principalHash` and `sessionHash` are one-way SHA-256, and
 * the payload's bytes never appear: what is recorded is the media type the LEADING
 * BYTES turned out to be, which is a format name rather than content.
 */
export interface AiCompanionAuditEvent {
  readonly tenantId: string
  /** The desktop's principal, hashed. Null on a handoff row: the phone has none. */
  readonly principalHash: string | null
  /** One-way hash of the session id, the same on all three rows so they correlate. */
  readonly sessionHash: string
  /** Which half of the handoff this row is about. */
  readonly stage: 'handoff' | 'delivery'
  /**
   * `completed` is an accepted handoff or a delivered payload. `failed_preflight` is
   * a refusal, with the refusal code in `reason`. `aborted` is a stream that ended
   * with nothing delivered, which is the row that separates "nobody scanned" from
   * "the desktop went away".
   */
  readonly outcome: 'completed' | 'failed_preflight' | 'aborted'
  /** The refusal code, or how a stream ended. Never a value from the payload. */
  readonly reason: string | null
  /** The DETECTED media type, never the declared one. Null on a refusal that never read bytes. */
  readonly mediaType: string | null
  /** The payload revision this row is about, or 0 when there is none. */
  readonly rev: number
  readonly occurredAt: string
  readonly latencyMs: number | null
}

export interface AiCompanionAuditSink {
  append(event: AiCompanionAuditEvent): Promise<void> | void
}

/** The audit-disabled fallback companion sink (live: PgCompanionAuditSink). */
export const noopCompanionAuditSink: AiCompanionAuditSink = {
  append: () => {},
}

/**
 * One contiguous, chain-ordered range of one tenant's audit rows, handed to the
 * host's off-site replication sink.
 *
 * Unlike the four sinks above, this one is NOT on the request path and never will be.
 * Replicating on every audit write would turn an object-store blip into a 503 on every
 * AI request, which is availability damage for zero integrity gain: the chain is
 * already durable in the database by the time anything is fanned out. So this is driven
 * by `tenant:ai:audit:replicate` on the operator's schedule, and there is deliberately
 * no synchronous mode.
 */
export interface AiAuditReplicationBatch {
  readonly tenantId: string
  /** First `seq` in the batch, inclusive. */
  readonly fromSeq: number
  /** Last `seq` in the batch, inclusive. This is what the checkpoint advances to. */
  readonly toSeq: number
  /** The chain checksum of the row at {@link toSeq}: this batch's own anchor. */
  readonly headChecksum: string
  /**
   * The rows, BYTE-IDENTICAL to what `tenant:ai:audit:export --format=ndjson` writes
   * over the same range, trailing newline included. That is the whole point of the
   * feature: the off-site copy re-walks under the same `tenant:ai:audit:verify`
   * discipline, so replication adds a copy without adding a second format to trust.
   * Content-free by construction, exactly like the export (one-way hashes, counts and
   * model identifiers; no prompt, completion, document or tool text).
   */
  readonly ndjson: string
}

/**
 * The host's off-site sink. Returns a RECEIPT: whatever the destination calls the thing
 * it just wrote (an S3 version id, a WORM ledger digest, a URL).
 *
 * The receipt is stored with the checkpoint and reported, never parsed and never
 * validated beyond being a bounded non-empty string. This library cannot tell an
 * immutable destination from a mutable one, and pretending otherwise by inspecting the
 * string would be exactly the theater the rest of this package refuses. What the
 * receipt buys is the ability to state "every row up to seq N exists off-box under
 * receipt R", which a loose file export cannot state at all.
 *
 * Throwing, hanging past the deadline, or returning an unusable receipt all mean the
 * same thing: the batch did not land, so the checkpoint does not move and the next run
 * resumes from the same place. A duplicate off-site batch is harmless; a gap is not.
 */
export type AiAuditReplicationSink = (
  batch: AiAuditReplicationBatch
) => Promise<{ readonly receipt: string }>

/**
 * One-way principal attribution: SHA-256 hex, never the raw identifier.
 *
 * Overloaded so the nullability follows the INPUT. A caller that holds a principal
 * gets a `string`, and callers that hold one are the majority: the per-user erasure
 * takes a non-optional principal, so a `string | null` return left it narrowing a
 * null that could not occur, and the arm written for that null was a branch no caller
 * could reach kept alive against the day it became reachable.
 */
export function hashAuditPrincipal(principal: string): string
export function hashAuditPrincipal(principal: string | null): string | null
export function hashAuditPrincipal(principal: string | null): string | null {
  if (principal === null) return null
  return createHash('sha256').update(principal, 'utf8').digest('hex')
}
