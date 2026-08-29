import { qualifyBackofficeTable } from '@adonisjs-lasagna/saas-tenancy/sdk'
import AIException from '../exceptions/ai_exception.js'
import { emitAiGuardEvent } from '../isthmus/ai_guard_audit.js'
import { AI_EXTRACTION_FEEDBACK_TABLE } from '../constants.js'

/**
 * The correction loop's store: which fields a model filled in that a human then
 * changed.
 *
 * What this is FOR, said plainly because the number is easy to over-read.
 * Production telemetry measures drift, not quality: it can say that answers
 * changed, never that they were right. A correction is the one signal in a live
 * system that carries ground truth, because a person looked at the document and
 * decided the model was wrong. Counting those per field and per model gives a hit
 * rate that no amount of latency and token telemetry can.
 *
 * What it is NOT for: it is not an audit trail, and it is not evidence. The audit
 * row is the evidence that an extraction happened, it is hash-chained and
 * append-only, and nothing here can amend it. This is a second, deletable store
 * that exists to be counted.
 *
 * NAME AND CONFIDENCE, NEVER THE VALUE, and structurally rather than by rule:
 * the path comes from the host's own schema, enumerated before the document
 * arrived, and there is no column a value could travel in. That matters more here
 * than almost anywhere else in the package, because the fields a human corrects
 * are exactly the ones worth correcting — the tax id, the amount, the name.
 *
 * FAIL-CLOSED on a write, like the ledger next door, but the cost is different and
 * worth being honest about: an action that cannot be fenced must not happen, while
 * a correction that cannot be recorded has already happened in the host's own
 * database. The refusal is still right — silently dropping corrections would make
 * the rate wrong in the flattering direction, and a metric quietly drifting toward
 * "the model is fine" is worse than a 503 the host can see and retry.
 *
 * Stateful only through the injected db, so it is a container singleton resolved
 * via `container.make`, never `new`-ed per request.
 */

/** The minimal Lucid surface this needs, injected so it never value-imports the eager core barrel. */
export interface ExtractionFeedbackQueryClient {
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
}

export interface ExtractionFeedbackDb {
  connection(name: string): ExtractionFeedbackQueryClient
}

export interface AiExtractionFeedbackDeps {
  /** Resolve the Lucid db manager, for the backoffice connection + raw queries. */
  getDb: () => Promise<ExtractionFeedbackDb>
  /** The backoffice connection name (the shared control schema lives there). */
  connectionName: string
  /**
   * The backoffice SCHEMA name (`config.backofficeSchemaName`), qualified through
   * {@link qualifyBackofficeTable} rather than a hardcoded `backoffice.` literal.
   */
  schemaName: string
  /**
   * The active tenancy scope id (the satellite ContextSeal). Raw queries bypass the
   * kernel ContextSeal, so this re-asserts that the row's tenant is the bound one,
   * exactly as `AiAuditWriter.append` and `AiActionLedger` do.
   */
  activeScopeTenantId: () => string | undefined
}

/** One corrected field: which one, and what the model claimed to know about it. */
export interface CorrectedField {
  /** The declared, index-free path (`lines[].amount`). Host vocabulary. */
  readonly path: string
  /**
   * What the model reported, when anything measured it. Null is the normal value
   * and means nothing did; it is not a low score.
   */
  readonly confidence: number | null
}

/** What the extraction being corrected was answered by. Frozen at answer time. */
export interface CorrectedExtraction {
  readonly nonce: string
  readonly schemaName: string
  readonly provider: string
  readonly model: string | null
  readonly modelVersion: string | null
}

export default class AiExtractionFeedback {
  /** The `"schema"."ai_extraction_feedback"` reference, derived once from the configured schema. */
  readonly #table: string

  constructor(private readonly deps: AiExtractionFeedbackDeps) {
    this.#table = qualifyBackofficeTable(deps.schemaName, AI_EXTRACTION_FEEDBACK_TABLE)
  }

  /**
   * Record that a human changed these fields of one extraction. Returns how many
   * rows are new.
   *
   * `ON CONFLICT DO NOTHING` is the whole idempotency story, and it is what makes
   * the resulting rate trustworthy. A form saved twice, a retried request, two
   * operators fixing the same field: all of them collapse to one row, because the
   * fact being recorded is "the model was wrong here", and a fact does not become
   * truer by being reported again. The returned count is therefore the number of
   * NEW failures, not the number of paths submitted, and a caller that wants "did
   * anything land" must read it rather than assume.
   *
   * One statement for the whole set rather than a loop: N round trips would make a
   * large correction slow for no benefit, and a partial failure halfway through a
   * loop would leave a submission half-recorded with no way to tell.
   */
  async record(
    tenantId: string,
    extraction: CorrectedExtraction,
    fields: readonly CorrectedField[]
  ): Promise<number> {
    this.#assertScope(tenantId)
    if (fields.length === 0) return 0

    const client = await this.#client()
    const bindings: unknown[] = []
    const tuples = fields.map((field) => {
      bindings.push(
        tenantId,
        extraction.nonce,
        extraction.schemaName,
        extraction.provider,
        extraction.model,
        extraction.modelVersion,
        field.path,
        field.confidence
      )
      return '(?, ?, ?, ?, ?, ?, ?, ?)'
    })

    try {
      // The tuple list is built from the field COUNT, so nothing a caller sent is
      // ever interpolated; each field contributes eight `?` placeholders.
      // safe-sql: #table is qualified via qualifyBackofficeTable (validates the schema); every value is a ? bind.
      const inserted = await client.rawQuery(
        `INSERT INTO ${this.#table}
           (tenant_id, extraction_nonce, schema_name, provider, model, model_version,
            field_path, confidence)
         VALUES ${tuples.join(', ')}
         ON CONFLICT (tenant_id, extraction_nonce, field_path) DO NOTHING`,
        bindings
      )
      return rowCount(inserted)
    } catch (error) {
      this.#failClosed(tenantId, 'record', error)
    }
  }

  /**
   * Drop every correction for one tenant (the purge seam).
   *
   * These rows carry no value and no principal, but they are still a record of a
   * tenant's own documents — which fields of which schemas their people had to
   * fix — so an erasure takes them. That is the difference from the audit chain,
   * which survives deliberately as non-PII evidence that something happened.
   *
   * Fail-closed like the epoch bump: a purge step that silently did nothing would
   * be a compliance bug, so the caller must see the failure.
   */
  async purgeTenant(tenantId: string): Promise<number> {
    const client = await this.#client()
    // safe-sql: #table is qualified via qualifyBackofficeTable (validates the schema); the tenant filter is a ? bind.
    const deleted = await client.rawQuery(`DELETE FROM ${this.#table} WHERE tenant_id = ?`, [
      tenantId,
    ])
    return rowCount(deleted)
  }

  async #client(): Promise<ExtractionFeedbackQueryClient> {
    const db = await this.deps.getDb()
    return db.connection(this.deps.connectionName)
  }

  /**
   * The satellite ContextSeal re-assert, mirroring `AiAuditWriter.append` and the
   * action ledger: a raw query bypasses the kernel seal, so a request already
   * bound to another tenant's scope must not be able to write this tenant's row.
   */
  #assertScope(tenantId: string): void {
    const active = this.deps.activeScopeTenantId()
    if (active !== undefined && active !== tenantId) {
      emitAiGuardEvent('guard.ai_scope_mismatch', {
        tenantId,
        metadata: { op: 'extraction_feedback' },
      })
      throw new AIException(
        'tenant_scope_mismatch',
        'Refusing the extraction-feedback write: the row tenant does not match the active tenancy scope.'
      )
    }
  }

  /** Every feedback failure lands here: emit, then throw a retryable 503. Typed `never` so callers narrow. */
  #failClosed(tenantId: string, stage: string, cause?: unknown): never {
    emitAiGuardEvent('guard.ai_extraction_feedback_unavailable', {
      tenantId,
      metadata: { stage },
    })
    throw new AIException(
      'extraction_feedback_unavailable',
      'The correction could not be recorded. It is refused rather than dropped: a hit rate ' +
        'that quietly loses failures drifts toward saying the model is fine. Retry once the ' +
        'store recovers.',
      cause !== undefined ? { cause } : undefined
    )
  }
}

/** Lucid's pg driver returns `{ rows, rowCount }`; narrowed here so the service never imports it. */
function rows(result: unknown): unknown[] {
  const out = (result as { rows?: unknown })?.rows
  return Array.isArray(out) ? out : []
}

function rowCount(result: unknown): number {
  const count = (result as { rowCount?: unknown })?.rowCount
  if (typeof count === 'number') return count
  return rows(result).length
}
