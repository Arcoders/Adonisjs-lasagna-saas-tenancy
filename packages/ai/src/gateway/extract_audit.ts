import { MAX_AI_EXTRACT_SCHEMA_DEPTH } from '../constants.js'
import type { CompiledExtractSchema } from './extract_schema.js'

/**
 * What an extraction is allowed to leave behind in the audit chain.
 *
 * The posture this exists to make real: output DLP does NOT redact the body of an
 * extraction whose schema the tenant declared. Asking a model for a tax id and then
 * masking the tax id is not a defense, it is a contradiction that costs a call and
 * returns nothing usable. So the answer ships whole.
 *
 * What is given back in exchange is this module. The audit row records WHICH fields
 * were answered and how sure anything was of them, and it cannot record what they
 * said. That is a structural property rather than a rule someone follows:
 *
 *  - Every `path` is enumerated from the HOST'S SCHEMA. Not from the model's answer,
 *    not from the document. A tenant's document cannot contribute a character to the
 *    output, because the output's vocabulary is fixed before the document arrives.
 *  - The only other things a note carries are a boolean and a number. There is no
 *    field a value could travel in, and `ai_extract_audit_value_free.spec.ts` fails
 *    the build if one is ever added.
 *
 * That is the whole trade, written where both halves are visible: the body is not
 * redacted, and the record of the body is a list of field names.
 */

/** One field of the declared schema, and what happened to it. Never what it said. */
export interface ExtractedFieldNote {
  /**
   * The dotted path as the schema declares it, with array levels written `[]`.
   * Host vocabulary, so it is safe to record and stable to query on.
   */
  readonly path: string
  /** Whether the answer carried anything at this path. Presence, never content. */
  readonly answered: boolean
  /**
   * How sure something that MEASURED it was, or null.
   *
   * Null is the default and it is not a low score: it means nothing measured this,
   * which is the truthful reading until a verification pass exists to derive one. A
   * fabricated 0.95 reads exactly like a measured 0.95 to whoever reads the row
   * later, and that is the reason this is nullable rather than defaulted.
   */
  readonly confidence: number | null
}

/**
 * The audit note for one extraction: one entry per declared field, in declaration
 * order, carrying presence and whatever confidence was actually derived.
 *
 * `confidenceByPath` is how a verification pass (which does not exist yet) hands in
 * evidence-derived scores. Absent, every note reports null, and no number appears
 * that nobody computed.
 */
export function summarizeExtraction(
  schema: CompiledExtractSchema,
  value: unknown,
  confidenceByPath?: ReadonlyMap<string, number>
): readonly ExtractedFieldNote[] {
  const paths: string[] = []
  collectPaths(schema.schema, '', paths, 0)
  return paths.map((path) => ({
    path,
    answered: isAnswered(value, splitPath(path)),
    confidence: confidenceByPath?.get(path) ?? null,
  }))
}

/**
 * Enumerate the leaf paths of a declared schema, in declaration order.
 *
 * Mirrors the walk `compileExtractSchema` already does for exact fields, including
 * its depth bound: a schema that compiled is a schema this terminates on, and the
 * bound is on the SCHEMA, so the size of the document cannot move it.
 */
function collectPaths(node: unknown, path: string, out: string[], depth: number): void {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) return
  if (depth > MAX_AI_EXTRACT_SCHEMA_DEPTH) return
  const record = node as Record<string, unknown>

  const properties = record.properties
  if (typeof properties === 'object' && properties !== null) {
    for (const [key, child] of Object.entries(properties as Record<string, unknown>)) {
      collectPaths(child, path === '' ? key : `${path}.${key}`, out, depth + 1)
    }
    return
  }
  if (record.items !== undefined) {
    collectPaths(record.items, `${path}[]`, out, depth + 1)
    return
  }
  // A leaf: no properties to descend into and no element schema. The root itself is
  // never a leaf (compileExtractSchema requires an object at the root), so an empty
  // path here would be a schema with nothing in it, which has nothing to report.
  if (path !== '') out.push(path)
}

/** A dotted path split into steps, where `[]` marks "descend into each element". */
function splitPath(path: string): readonly string[] {
  return path.split('.').flatMap((step) => (step.endsWith('[]') ? [step.slice(0, -2), '[]'] : step))
}

/**
 * Did the answer carry anything at this path?
 *
 * Presence only, and short-circuiting: an array is walked until one element answers,
 * so a document with ten thousand line items costs one hit rather than ten thousand.
 * `null` counts as unanswered, because a model writing null is telling us it did not
 * find the field, which is the same fact as leaving it out.
 */
function isAnswered(value: unknown, steps: readonly string[]): boolean {
  if (value === undefined || value === null) return false
  if (steps.length === 0) return true
  const [step, ...rest] = steps
  if (step === '[]') {
    return Array.isArray(value) && value.some((element) => isAnswered(element, rest))
  }
  if (typeof value !== 'object' || Array.isArray(value)) return false
  return isAnswered((value as Record<string, unknown>)[step!], rest)
}
