import type { HttpContext } from '@adonisjs/core/http'
import { authorizeAiAccess, resolveRequestTenant } from './access_gate.js'
import AIException from '../runtime/ai_exception.js'
import { resolveExtractSchema } from './extract_registry.js'
import { extractSchemaLeaves } from './extract_audit.js'
import { verifyExtractionHandle, type ExtractionResolution } from './extraction_handle.js'
import type AiExtractionFeedback from '../services/extraction_feedback.js'
import type { CorrectedField } from '../services/extraction_feedback.js'
import { MAX_AI_EXTRACTION_FEEDBACK_FIELDS } from '../config/constants.js'
import type { AiConfig } from '../config/define_config.js'

export interface AiFeedbackControllerDeps {
  feedback: AiExtractionFeedback
  /** The signing key for extraction handles. Absent ⇒ the route refuses everything. */
  handleMacKey: Buffer | undefined
  config: AiConfig | undefined
}

/**
 * `POST /ai/extract/feedback`: a person changed a field the model filled in.
 *
 * This closes the correction loop. The model's half is already recorded on every
 * extraction (which declared fields it answered, and how sure anything was); this
 * is the half that says one of those answers was not the one that was kept, which
 * is the only ground truth a live system ever gets.
 *
 * WHAT IT WILL NOT ACCEPT, and each refusal is here because the alternative
 * corrupts a number rather than breaking a request:
 *
 *  - A `resolution` whose handle does not verify. The handle is signed over the
 *    tenant, the schema and the model that answered, so a correction cannot be
 *    filed against a model that did not run, or another tenant's extraction, or a
 *    schema it did not belong to. 403 without saying which part failed.
 *  - A path that is not a DECLARED LEAF of that schema. The paths are the schema's
 *    own vocabulary, so an arbitrary string has no business in the table: it would
 *    never join to anything on the denominator side, and a free-text column in a
 *    store that promises to hold no values is exactly the wrong thing to have.
 *  - More paths than the bound. Each one becomes a row.
 *
 * There is deliberately no confidence in the request. The model's confidence is
 * already in the audit row's derivation trace, and a number a CLIENT supplies for
 * "how sure the model was" is a number the client made up. Recording it would put
 * a fabricated measurement next to real ones, indistinguishable later.
 *
 * Behind the same membership gate as every other AI route, and free: no
 * reservation, no provider call. Correcting a model must not cost money, or the
 * hosts who correct the most would be the ones penalised for it.
 */
export default class AiFeedbackController {
  constructor(private readonly deps: AiFeedbackControllerDeps) {}

  async submit(ctx: HttpContext): Promise<void> {
    const tenant = await resolveRequestTenant(ctx)
    await authorizeAiAccess(ctx, tenant, this.deps.config)

    const key = this.deps.handleMacKey
    if (key === undefined) {
      // No APP_KEY to verify with. Refusing beats accepting: an unverifiable
      // correction still lands in the metric, and a metric built from claims
      // nobody checked is worse than no metric.
      throw new AIException(
        'extraction_feedback_invalid',
        'Extraction feedback is unavailable: this deployment has no key to verify an ' +
          'extraction handle with.'
      )
    }

    const body = parseFeedbackBody(ctx.request.body())
    const nonce = verifyExtractionHandle(key, tenant.id, body.schema, body.resolution)
    if (nonce === null) {
      // One message for every way a handle can fail to verify. Naming the reason
      // would say whether the tenant, the schema or the model was the mismatch,
      // which is an oracle for constructing the next attempt.
      throw new AIException(
        'extraction_feedback_invalid',
        'The extraction handle did not verify for this tenant and schema.'
      )
    }

    // Throws `invalid_request` when the name is not declared. That is reachable
    // even after a handle verifies: the handle proves the schema was declared when
    // the extraction RAN, and a host can remove one afterwards. Refusing is right
    // either way, because without the declaration there is nothing to check the
    // paths against.
    const compiled = resolveExtractSchema(this.deps.config?.extract, body.schema)

    const declared = new Set(extractSchemaLeaves(compiled).map((leaf) => leaf.path))
    const unknown = body.paths.filter((path) => !declared.has(path))
    if (unknown.length > 0) {
      throw new AIException(
        'invalid_request',
        `These are not declared fields of "${body.schema}": ${unknown.slice(0, 5).join(', ')}. ` +
          `Paths are the schema's own dotted names with one [] per array level and no indices.`
      )
    }

    const fields: CorrectedField[] = body.paths.map((path) => ({ path, confidence: null }))
    const recorded = await this.deps.feedback.record(
      tenant.id,
      {
        nonce,
        schemaName: body.schema,
        provider: body.resolution.provider,
        model: body.resolution.model,
        modelVersion: body.resolution.modelVersion,
      },
      fields
    )

    // `recorded` is how many are NEW, not how many were sent: a form saved twice
    // collapses to one row, and the client is told so rather than left to assume.
    ctx.response.ok({ recorded, submitted: fields.length })
  }
}

/** The parsed submission. Everything is rebuilt from `unknown`, field by field. */
interface FeedbackBody {
  readonly schema: string
  readonly resolution: ExtractionResolution
  readonly paths: readonly string[]
}

function parseFeedbackBody(raw: unknown): FeedbackBody {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    invalid('the request body must be a JSON object')
  }
  const record = raw as Record<string, unknown>

  const schema = record.schema
  if (typeof schema !== 'string' || schema.length === 0) {
    invalid('`schema` must name one of the declared extract schemas')
  }

  const resolution = record.resolution
  if (typeof resolution !== 'object' || resolution === null || Array.isArray(resolution)) {
    invalid('`resolution` must be the object the extraction answered with')
  }
  const res = resolution as Record<string, unknown>
  if (typeof res.handle !== 'string' || typeof res.provider !== 'string') {
    invalid('`resolution.handle` and `resolution.provider` must be strings')
  }
  if (res.model !== null && typeof res.model !== 'string') {
    invalid('`resolution.model` must be a string or null')
  }
  if (res.modelVersion !== null && typeof res.modelVersion !== 'string') {
    invalid('`resolution.modelVersion` must be a string or null')
  }

  const paths = record.paths
  if (!Array.isArray(paths) || paths.length === 0) {
    invalid('`paths` must be a non-empty array of corrected field paths')
  }
  if (paths.length > MAX_AI_EXTRACTION_FEEDBACK_FIELDS) {
    invalid(
      `at most ${MAX_AI_EXTRACTION_FEEDBACK_FIELDS} paths per submission; each one becomes a row`
    )
  }
  for (const path of paths) {
    if (typeof path !== 'string' || path.length === 0) {
      invalid('every entry of `paths` must be a non-empty string')
    }
  }
  // Deduplicated here as well as by the unique index. The index is what makes the
  // metric correct across requests; this makes ONE request's own repeats collapse
  // before they reach a multi-row insert, where they would conflict with
  // themselves rather than with a prior row.
  const unique = [...new Set(paths as string[])]

  return {
    schema,
    resolution: {
      handle: res.handle,
      provider: res.provider,
      model: (res.model as string | null) ?? null,
      modelVersion: (res.modelVersion as string | null) ?? null,
    },
    paths: unique,
  }
}

function invalid(message: string): never {
  throw new AIException('invalid_request', message)
}
