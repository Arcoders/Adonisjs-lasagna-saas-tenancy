/**
 * What a CALLER may put in a column of the append-only trail.
 *
 * X5 of `06-extraction.md` (D3-I5): "No value a caller chose can decide whether an append-only
 * audit row exists, or fire the audit alarm."
 *
 * ## HALF OF THAT INVARIANT IS ALREADY TRUE AND THIS MODULE IS THE OTHER HALF
 *
 * The design was written against a tree where no bound existed anywhere, and its sharpest claim
 * was that an oversized `model` reaches the row, raises `22001` inside the append transaction,
 * and fires `guard.ai_audit_write_failed`, the deployment's audit-outage alarm, at a caller's
 * choosing. That is no longer true of this tree: `boundAuditStrings` runs on the one append path,
 * before the checksum, so every string column is already truncated to its declared width and no
 * caller value can stop a row existing or trip the alarm. Checked against the instrument rather
 * than the paragraph, which is what the bundle asks for.
 *
 * WHAT SURVIVES IS WHAT THE ROW SAYS. Truncating fail-open is right at the writer, because the
 * defect being avoided there is a row that does not survive, and losing the tail of a `reason`
 * beats losing the chain's next link. It is the wrong answer for a value the CALLER chose: the
 * trail then records, append-only and for ever, that somebody asked for a 255-character model
 * nobody asked for. The caller is still there to be told, so they are told.
 *
 * ## THE BOUND IS DERIVED FROM THE COLUMN, NEVER DECLARED BESIDE IT
 *
 * This is X6's lesson applied one rail later: an independent literal here would advertise a
 * maximum the trail cannot hold the moment either number moves, and the two would be edited by
 * different people a year apart. `AI_AUDIT_COLUMN_BOUNDS` is itself held against the migration
 * stubs in both directions by `contracts_ai_audit_column_bounds.spec.ts`, so the chain from a
 * caller's request to a `varchar` width is complete and each link is checked.
 *
 * ## WHY A PREDICATE AND NOT A BRAND
 *
 * The design asks for `AuditColumn<N>` over every string field of `AiAuditRow`, with two
 * constructors, so that each construction site has to be revisited. It is DECLINED, and the
 * reason is that the premise moved: a brand forces thirteen sites to re-establish a property the
 * `boundAuditStrings` choke already holds unconditionally for every row, including the rows of
 * whatever controller somebody writes next. The design's own honest bound says "an `as` cast
 * reproduces the bug afterwards", so the brand's strength rests on a scan either way, and a scan
 * over one choke plus one predicate is both cheaper and stronger than a scan over thirteen
 * branded fields. What a brand would add over this module is nothing a reader of the trail can
 * see.
 *
 * `check-ai-caller-model-bounded.mjs` is the scan, and it holds the half a type cannot: that
 * every controller validating a caller's `model` goes through here, in both directions.
 */
import { AI_AUDIT_COLUMN_BOUNDS } from './ai_audit_writer.js'

/**
 * The longest `model` a caller may name, which is the width of the column that records it.
 *
 * Exported so a spec can state the figure a client sees, and read from the bounds table rather
 * than copied, so the two cannot be edited apart.
 */
export const MAX_AI_CALLER_MODEL_CHARS = AI_AUDIT_COLUMN_BOUNDS.model

/**
 * Why a caller's `model` is not usable, or `undefined` when it is.
 *
 * A REASON AND NOT A BOOLEAN, for the reason this package keeps finding: the caller has to be
 * told which rule they broke, and four controllers writing four sentences about one rule is how
 * three of them end up describing it slightly wrongly. `undefined` for an absent value is not a
 * pass hiding a gap: `model` is optional at every surface, and what is absent is what the router
 * resolves a default for.
 */
export function callerModelRejection(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length === 0) {
    return 'model, when set, must be a non-empty string'
  }
  if (value.length > MAX_AI_CALLER_MODEL_CHARS) {
    return (
      `model must be at most ${MAX_AI_CALLER_MODEL_CHARS} characters, which is the width of the ` +
      `audit column that records it. A longer name would be TRUNCATED into the append-only ` +
      `trail, so the row would state for ever that this request asked for a model it did not ask ` +
      `for`
    )
  }
  return undefined
}
