import type AiAuditWriter from './ai_audit_writer.js'
import { AI_AUDIT_FIELDS_VERSION, type AiAuditRow } from './ai_audit_writer.js'
import { AI_PRINCIPAL_HASH_VERSION } from './audit_seam.js'
import type {
  AiGatewayAuditEvent,
  AiGatewayAuditSink,
  AiEmbeddingAuditEvent,
  AiEmbeddingAuditSink,
  AiRetrievalAuditEvent,
  AiRetrievalAuditSink,
  AiExtractionAuditEvent,
  AiExtractionAuditSink,
  AiToolAuditEvent,
  AiToolAuditSink,
  AiCompanionAuditEvent,
  AiCompanionAuditSink,
} from './audit_seam.js'

/**
 * The real audit sinks. Each implements one of the FROZEN sink
 * interfaces from `audit_seam.ts` and maps its non-PII event onto a shared
 * {@link AiAuditRow} (the `op` discriminator names the choke point; fields another
 * op does not carry take a neutral default), then hands it to the one
 * {@link AiAuditWriter}. The mapping is the only place an event field becomes a
 * persisted column, so `check-ai-invariant-5` scans this file for any PII-stem
 * key. The sinks do NOT catch the writer's throw: a fail-closed audit failure must
 * surface to the controller, never be swallowed here.
 *
 * Every sink stamps {@link AI_AUDIT_FIELDS_VERSION} on the row it builds, so a new
 * row is always written under the current canonical field set while historical
 * rows keep verifying under theirs. The chat sink carries the currency governor's
 * estimate and settled figure; the embed, retrieval and tool sinks do not. Neither
 * needs another version bump: the columns already exist.
 *
 * Every sink stamps the POLICY DIGEST through an injected reader rather than taking it
 * on the event. Threading it through four frozen event shapes and their thirty-odd
 * emission sites would have been thirty chances to forget one, and a row missing its
 * digest is indistinguishable from a row that was genuinely ungoverned. Reading it
 * from the request once, in one place, cannot be forgotten at a call site because
 * there is no call site to forget it at. The reader is synchronous and answers null
 * when nothing resolved a policy, which keeps a fail-closed audit write from ever
 * waiting on a host callback.
 */

/** Resolve the digest of the policy governing the current request, or null when none did. */
export type PolicyDigestReader = () => string | null

/** The v2 cost columns a given sink does not populate, so each mapping states the absence once. */
const UNPRICED = {
  estimatedCostMicros: null,
  actualCostMicros: null,
} as const

/** The reader every sink falls back to when the policy engine is not wired. */
const UNGOVERNED: PolicyDigestReader = () => null

export class PgChatAuditSink implements AiGatewayAuditSink {
  constructor(
    private readonly writer: AiAuditWriter,
    private readonly policyDigest: PolicyDigestReader = UNGOVERNED
  ) {}

  async append(event: AiGatewayAuditEvent): Promise<void> {
    const row: AiAuditRow = {
      tenantId: event.tenantId,
      op: 'chat',
      outcome: event.outcome,
      reason: event.reason,
      principalHash: event.principalHash,
      sourceHash: null,
      provider: event.provider,
      model: event.model,
      tokens: event.tokensSettled,
      fragments: event.fragments,
      embeddingsCount: 0,
      dimension: 0,
      matchCount: 0,
      idempotentReplay: event.idempotentReplay,
      occurredAt: event.occurredAt,
      fieldsVersion: AI_AUDIT_FIELDS_VERSION,
      hashVersion: AI_PRINCIPAL_HASH_VERSION,
      modelVersion: event.modelVersion,
      latencyMs: event.latencyMs,
      // Both, or neither. The estimate alone proves nothing: it is the GAP between what
      // was authorized and what was spent that says whether the estimator is calibrated,
      // and a row carrying only one half cannot be read that way.
      estimatedCostMicros: event.estimatedCostMicros,
      actualCostMicros: event.actualCostMicros,
      policyDigest: this.policyDigest(),
      derivation: null,
    }
    await this.writer.append(row)
  }
}

export class PgEmbeddingAuditSink implements AiEmbeddingAuditSink {
  constructor(
    private readonly writer: AiAuditWriter,
    private readonly policyDigest: PolicyDigestReader = UNGOVERNED
  ) {}

  async append(event: AiEmbeddingAuditEvent): Promise<void> {
    const row: AiAuditRow = {
      tenantId: event.tenantId,
      op: 'embedding',
      outcome: event.outcome,
      reason: event.reason,
      principalHash: event.actorHash,
      sourceHash: event.sourceHash,
      provider: null,
      model: event.model,
      tokens: event.tokens,
      fragments: 0,
      embeddingsCount: event.embeddingsCount,
      dimension: event.dimension,
      matchCount: 0,
      idempotentReplay: false,
      occurredAt: event.occurredAt,
      fieldsVersion: AI_AUDIT_FIELDS_VERSION,
      hashVersion: AI_PRINCIPAL_HASH_VERSION,
      // An embed's `model` already IS what the provider answered with, so there is
      // no second identifier to record and inventing one would be noise.
      modelVersion: null,
      latencyMs: event.latencyMs,
      ...UNPRICED,
      policyDigest: this.policyDigest(),
      derivation: null,
    }
    await this.writer.append(row)
  }
}

export class PgRetrievalAuditSink implements AiRetrievalAuditSink {
  constructor(
    private readonly writer: AiAuditWriter,
    private readonly policyDigest: PolicyDigestReader = UNGOVERNED
  ) {}

  async append(event: AiRetrievalAuditEvent): Promise<void> {
    const row: AiAuditRow = {
      tenantId: event.tenantId,
      op: 'retrieval',
      outcome: event.outcome,
      reason: event.reason,
      principalHash: event.actorHash,
      sourceHash: null,
      provider: null,
      model: event.model,
      tokens: event.tokens,
      fragments: 0,
      embeddingsCount: 0,
      dimension: 0,
      matchCount: event.matchCount,
      idempotentReplay: false,
      occurredAt: event.occurredAt,
      fieldsVersion: AI_AUDIT_FIELDS_VERSION,
      hashVersion: AI_PRINCIPAL_HASH_VERSION,
      modelVersion: null,
      latencyMs: event.latencyMs,
      ...UNPRICED,
      policyDigest: this.policyDigest(),
      derivation: null,
    }
    await this.writer.append(row)
  }
}

export class PgExtractionAuditSink implements AiExtractionAuditSink {
  constructor(
    private readonly writer: AiAuditWriter,
    private readonly policyDigest: PolicyDigestReader = UNGOVERNED
  ) {}

  async append(event: AiExtractionAuditEvent): Promise<void> {
    // The same checksum-preserving reuse the tool sink documents, for the same
    // reason: `canonicalAuditFields` is POSITIONAL, so a new column would rebreak
    // every historical row's chain. An extraction row therefore borrows three
    // counters no extraction otherwise needs:
    //   fieldsDeclared -> embeddingsCount
    //   fieldsAnswered -> dimension
    //   attempts       -> matchCount
    // `op: 'extraction'` is the sole discriminator: do not read dimension,
    // embeddingsCount or matchCount on such a row as a vector dimension, an
    // embedding count, or a search match count. Documented in ai.md and pinned by
    // security_audit_seam_extraction_non_pii_fields. Neither the document nor any
    // extracted value is ever mapped in: the event upstream cannot carry one.
    const row: AiAuditRow = {
      tenantId: event.tenantId,
      op: 'extraction',
      outcome: event.outcome,
      reason: event.reason,
      principalHash: event.principalHash,
      sourceHash: event.schemaHash,
      provider: event.provider,
      model: event.model,
      tokens: event.tokens,
      fragments: 0,
      embeddingsCount: event.fieldsDeclared,
      dimension: event.fieldsAnswered,
      matchCount: event.attempts,
      idempotentReplay: event.idempotentReplay,
      occurredAt: event.occurredAt,
      fieldsVersion: AI_AUDIT_FIELDS_VERSION,
      hashVersion: AI_PRINCIPAL_HASH_VERSION,
      modelVersion: event.modelVersion,
      latencyMs: event.latencyMs,
      estimatedCostMicros: event.estimatedCostMicros,
      actualCostMicros: event.actualCostMicros,
      policyDigest: this.policyDigest(),
      // The one sink with an account to give: which fields were filled, which rules
      // ran, which identifiers were checked. Every other row on this trail is a single
      // operation with nothing to derive.
      derivation: event.derivation,
    }
    await this.writer.append(row)
  }
}

export class PgToolAuditSink implements AiToolAuditSink {
  constructor(
    private readonly writer: AiAuditWriter,
    private readonly policyDigest: PolicyDigestReader = UNGOVERNED
  ) {}

  async append(event: AiToolAuditEvent): Promise<void> {
    // LOAD-BEARING chain-integrity reuse. `canonicalAuditFields` in
    // ai_audit_writer.ts is a POSITIONAL array: adding an element would rebreak
    // every historical row's checksum. So a tool row must NOT introduce a new
    // column; it reuses three neutral fields that no tool row otherwise needs:
    //   toolName -> model      (a tool row's "model" IS the invoked tool name)
    //   round    -> matchCount (the loop round, reusing retrieval's match counter)
    //   mode     -> provider   ('read' | 'action'; a tool row has no LLM provider)
    // These are DELIBERATE, checksum-preserving reuses, NOT literal model / provider
    // / match-count values. `op: 'tool'` is the sole discriminator: do not read
    // model / provider / matchCount on a `tool` row as an LLM model, provider, or
    // match count. Documented in ai-tools.md and pinned by
    // security_audit_seam_tool_non_pii_fields. Neither the arguments nor the result
    // is ever mapped in (they are non-PII-frozen out of the event upstream).
    const row: AiAuditRow = {
      tenantId: event.tenantId,
      op: 'tool',
      outcome: toRowOutcome(event.outcome),
      reason: event.reason,
      principalHash: event.principalHash,
      sourceHash: null,
      provider: event.mode,
      model: event.toolName,
      tokens: event.tokens,
      fragments: 0,
      embeddingsCount: 0,
      dimension: 0,
      matchCount: event.round,
      idempotentReplay: false,
      occurredAt: event.occurredAt,
      fieldsVersion: AI_AUDIT_FIELDS_VERSION,
      hashVersion: AI_PRINCIPAL_HASH_VERSION,
      modelVersion: null,
      latencyMs: event.latencyMs,
      ...UNPRICED,
      policyDigest: this.policyDigest(),
      derivation: null,
    }
    await this.writer.append(row)
  }
}

export class PgCompanionAuditSink implements AiCompanionAuditSink {
  constructor(
    private readonly writer: AiAuditWriter,
    private readonly policyDigest: PolicyDigestReader = UNGOVERNED
  ) {}

  async append(event: AiCompanionAuditEvent): Promise<void> {
    // The same checksum-preserving reuse the tool sink documents, and for the same
    // reason: `canonicalAuditFields` is POSITIONAL, so a new column would rebreak
    // every historical row's chain. A companion row borrows three neutral fields no
    // companion row otherwise needs:
    //   stage     -> provider   ('handoff' | 'delivery'; there is no LLM provider)
    //   mediaType -> model      (the DETECTED media type, never a model name)
    //   rev       -> matchCount (which payload revision, reusing retrieval's counter)
    // `op: 'companion'` is the sole discriminator: do not read provider, model or
    // matchCount on such a row as a provider, a model, or a search match count. The
    // session hash goes in `sourceHash`, which is where every other op's correlating
    // hash already lives, so the three rows of one handoff join without a new column.
    const row: AiAuditRow = {
      tenantId: event.tenantId,
      op: 'companion',
      outcome: event.outcome,
      reason: event.reason,
      principalHash: event.principalHash,
      sourceHash: event.sessionHash,
      provider: event.stage,
      model: event.mediaType,
      tokens: 0,
      fragments: 0,
      embeddingsCount: 0,
      dimension: 0,
      matchCount: event.rev,
      idempotentReplay: false,
      occurredAt: event.occurredAt,
      fieldsVersion: AI_AUDIT_FIELDS_VERSION,
      hashVersion: AI_PRINCIPAL_HASH_VERSION,
      modelVersion: null,
      latencyMs: event.latencyMs,
      ...UNPRICED,
      policyDigest: this.policyDigest(),
      derivation: null,
    }
    await this.writer.append(row)
  }
}

/**
 * Map a tool-event outcome onto the shared row's outcome, keeping the precise
 * category in `reason`: a refusal that never ran is a preflight-style refusal, a
 * handler that ran then broke is an abort.
 *
 * `intent` used to collapse to `aborted` here, because the shared row carried only
 * three values and an intent is genuinely not yet a success. Wave 15 made `intent`
 * first-class on the row (chat, embed and retrieve now write one too), so it maps
 * to itself and a reader no longer has to know that one particular `aborted` row
 * with one particular reason means something else entirely.
 */
function toRowOutcome(outcome: AiToolAuditEvent['outcome']): AiAuditRow['outcome'] {
  switch (outcome) {
    case 'completed':
      return 'completed'
    case 'denied':
      return 'failed_preflight'
    case 'intent':
      return 'intent'
    // Three event outcomes, one row value. `unknown` lands as `aborted` with its own reason
    // word, which is the honest mapping rather than a shortcut: the row's vocabulary has no
    // member for "we do not know" and adding one would move `canonicalAuditFields`, rebreaking
    // every historical checksum. `aborted` is true of an indeterminate run, and the reason word
    // the executor writes is what says which of the three it was.
    case 'failed':
    case 'error':
    case 'unknown':
      return 'aborted'
    // A CHALLENGE MAPS TO `intent` AND THAT IS AN HONEST WEAK MAPPING, in those words.
    // The row's vocabulary has four members and none of them means "a human was asked
    // and we are waiting", so of the four `intent` is the only one that is not FALSE of
    // a challenge: nothing completed, nothing failed in preflight, nothing was aborted,
    // and the row is written before the effect. What is lost is the difference between
    // "about to run it" and "not running it until somebody agrees", and only the reason
    // word, `action_challenge` or `action_rechallenge_settled`, carries that. Closing it
    // properly needs a fifth row member, which moves `canonicalAuditFields` and rebreaks
    // every historical checksum, which is the same reason `unknown` was mapped rather
    // than added above.
    case 'challenged':
      return 'intent'
  }
}
