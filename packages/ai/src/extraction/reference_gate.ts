import { mapWithConcurrency } from '@adonisjs-lasagna/sol/sdk'
import {
  DEFAULT_AI_MAX_REFERENCES,
  DEFAULT_AI_REFERENCE_CONCURRENCY,
  DEFAULT_AI_REFERENCE_TIMEOUT_MS,
  MAX_AI_REFERENCE_CONCURRENCY,
  MAX_AI_REFERENCES_PER_ANSWER,
  MAX_AI_REFERENCE_TIMEOUT_MS,
} from '../config/constants.js'
import type { AIExtractConfig } from '../config/define_config.js'
import type { CompiledExtractSchema, ExtractPathStep, ReferenceField } from './extract_schema.js'
import type { AIReference, AIReferenceResolver } from '../config/reference_resolver.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { runHostCallback, type HostCallFailure } from '../runtime/host_deadline.js'

/**
 * Resolve every reference an answer carries, or refuse the answer.
 *
 * The model reads an identifier off a document and cannot know whether the thing it
 * names exists. The host can. So a field marked `x-ref` is looked up before the
 * answer ships, and one that does not resolve refuses the whole extraction rather
 * than riding along as a warning nobody reads. That is the same admission test the
 * DLP detectors passed: it is DECIDABLE. Scoring hallucination is not, and is still
 * not shipped.
 *
 * This seam points from a model's output at a host's database, so it carries its
 * bounds from the first day rather than growing them after an incident:
 *
 *  - **A budget.** More references than the deployment allows refuses the answer
 *    instead of resolving a prefix. Truncating would report "everything resolved"
 *    about an answer that was never fully checked, and the amplification it exists
 *    to stop is exactly a document that carries a thousand line items.
 *  - **Bounded concurrency**, `mapWithConcurrency` and never `Promise.all`. The
 *    fan-out is the satellite's job precisely because a host handed the whole list
 *    is the one deciding how hard to hit its own pool.
 *  - **One total deadline**, raced. Per-lookup deadlines multiply by the budget into
 *    a worst case nobody chose, and a resolver that hangs must not be able to hold a
 *    request open: it degrades to a fail-closed refusal.
 *
 * Every failure here is fail-closed. A refused reference, a resolver that threw, and
 * a deadline that fired are three different verdicts because the operator's move
 * differs, but none of them lets the answer through.
 */

/** What resolution decided, as a verdict rather than a throw. */
export type ReferenceVerdict =
  | { readonly ok: true; readonly resolved: readonly ResolvedReference[] }
  | { readonly ok: false; readonly reason: 'over_budget'; readonly detail: string }
  | {
      readonly ok: false
      readonly reason: 'unresolved'
      readonly detail: string
      /** The reference that failed, for the guard and the audit note. Never its value. */
      readonly at: { readonly path: string; readonly kind: string }
    }
  | {
      readonly ok: false
      readonly reason: 'unavailable'
      readonly detail: string
      /**
       * WHICH of the three things happened to the host's rail, carried rather than
       * collapsed. The `catch` that stood here answered one `unavailable` for all
       * three, under a comment arguing that a throw and a deadline are the same
       * verdict because an operator's move is the same. That argument is sound for
       * those two and says nothing about the third: a CLIENT hanging up mid-request
       * was reported as the host's lookup not answering, so somebody went and looked
       * at a repository that was fine. The cause is data here and the code is the
       * controller's, which keeps the choice of status where it already was.
       */
      readonly cause: HostCallFailure
    }

/** One reference and what became of it. Content-free: a path, a kind, a boolean. */
export interface ResolvedReference {
  readonly path: string
  readonly kind: string
  /**
   * How this entry came to be settled. X7(d).
   *
   * `resolved` is the host's lookup having said yes. `present_empty` is an identifier the model
   * answered with an empty string on a field the host did NOT require, which is settled without
   * anything being dialed: the resolver is never handed `''`, because a lookup for the empty
   * identifier is a question the host did not ask and whose answer, either way, would be wrong
   * to record. Both are facts worth keeping, which is the point of recording the second at all:
   * before X7(d) an empty identifier was dropped from the collection and the trace said the
   * answer carried nothing to check.
   */
  readonly how: 'resolved' | 'present_empty'
}

/**
 * A reference field that is present and EMPTY, which used to be the same as absent.
 *
 * `collectField` read `typeof node === 'string' && node.length > 0` and contributed nothing
 * otherwise, so an `x-ref` field the model answered with `""` was never looked up and never
 * recorded, on a gate whose whole contract is that every marked field is looked up. The two
 * cases it folded together are different: on an optional field a blank is a field the model left
 * alone, and on a REQUIRED one it is an identifier the host obliged itself to resolve and did
 * not, which is unresolved rather than absent.
 */
export interface EmptyReference {
  readonly path: string
  readonly kind: string
  /** Whether the host's schema named this field in its parent's `required` array. */
  readonly required: boolean
}

/**
 * What the answer carries, PARTITIONED before anything is dialed.
 *
 * The split is here rather than inside `resolveReferences` for one reason and it is the reason
 * `06-extraction.md` states in those words: the host resolver is deliberately not dialed with
 * `''`. Keeping the empty ones out of the dialable list makes that a property of the type a
 * reader can see, instead of a filter somebody has to keep remembering inside the loop.
 */
export interface CollectedReferences {
  /** Identifiers with a value. These, and only these, reach the host's resolver. */
  readonly dialable: readonly AIReference[]
  /** Present and empty. See {@link EmptyReference}. */
  readonly empty: readonly EmptyReference[]
}

export interface ReferenceSettings {
  readonly maxReferences: number
  readonly concurrency: number
  readonly timeoutMs: number
}

/** Clamp the host's numbers into the bounds this package will actually run. */
export function resolveReferenceSettings(extract: AIExtractConfig | undefined): ReferenceSettings {
  const clamp = (value: number | undefined, fallback: number, ceiling: number) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
    return Math.max(1, Math.min(Math.trunc(value), ceiling))
  }
  return {
    maxReferences: clamp(
      extract?.maxReferences,
      DEFAULT_AI_MAX_REFERENCES,
      MAX_AI_REFERENCES_PER_ANSWER
    ),
    concurrency: clamp(
      extract?.referenceConcurrency,
      DEFAULT_AI_REFERENCE_CONCURRENCY,
      MAX_AI_REFERENCE_CONCURRENCY
    ),
    timeoutMs: clamp(
      extract?.referenceTimeoutMs,
      DEFAULT_AI_REFERENCE_TIMEOUT_MS,
      MAX_AI_REFERENCE_TIMEOUT_MS
    ),
  }
}

/**
 * Read every reference out of a validated answer, in declaration order.
 *
 * Walks the SCHEMA's reference fields rather than the answer's keys, so the set of
 * things that can be looked up is fixed before the document arrives. An array level
 * fans out to one reference per element, which is where a budget earns its keep.
 *
 * A path that is absent or is not a string contributes nothing: presence is the
 * validator's job and it has already run, so a missing optional field here is a
 * field the host did not require rather than something to refuse twice.
 */
export function collectReferences(
  schema: CompiledExtractSchema,
  value: unknown
): CollectedReferences {
  const out: Collecting = { dialable: [], empty: [] }
  // `field.steps`, never `field.path.split('.')`. Re-deriving the hops here meant a
  // second implementation of the compiler's path grammar, and the two disagreed the
  // moment a reference sat under two array levels: `tables[][]` lost one suffix, the
  // reader looked for a property literally named `tables[]`, found nothing and
  // returned, and the answer shipped with the gate recording that it carried no
  // identifiers to check. Fail-open on the gate whose whole contract is that every
  // marked field is looked up. Now there is one producer and no parser.
  for (const field of schema.referenceFields) collectField(value, field, field.steps, out)
  return out
}

/** The two lists {@link collectReferences} fills, mutable while it walks. */
interface Collecting {
  readonly dialable: AIReference[]
  readonly empty: EmptyReference[]
}

function collectField(
  node: unknown,
  field: ReferenceField,
  steps: readonly ExtractPathStep[],
  out: Collecting
): void {
  const [head, ...rest] = steps
  if (head === undefined) {
    // THE THIRD CASE, which used to be the first one's. `node.length > 0` was the whole
    // condition, so a present and EMPTY identifier fell out of the walk beside an absent
    // one, and the two are different things: absence is the validator's business and it
    // has already run, while a blank on a marked field is an identifier the model
    // answered with nothing. On a required field that is unresolved; on an optional one
    // it is a fact to record rather than to refuse. Neither was either.
    if (typeof node !== 'string') return
    if (node.length === 0) {
      out.empty.push({ path: field.path, kind: field.kind, required: field.required })
      return
    }
    out.dialable.push({ path: field.path, kind: field.kind, value: node })
    return
  }
  descend(readKey(node, head.key), head.arrayDepth, field, rest, out)
}

/** Peel `depth` array levels, fanning out at each, then continue with the next hop. */
function descend(
  node: unknown,
  depth: number,
  field: ReferenceField,
  rest: readonly ExtractPathStep[],
  out: Collecting
): void {
  if (depth === 0) {
    collectField(node, field, rest, out)
    return
  }
  if (!Array.isArray(node)) return
  for (const element of node) descend(element, depth - 1, field, rest, out)
}

function readKey(node: unknown, key: string): unknown {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) return undefined
  return (node as Record<string, unknown>)[key]
}

/**
 * Resolve a set of references under the deployment's bounds.
 *
 * The order of the checks is the order of the costs. The budget is checked before
 * anything is dialed, so an answer that was never going to be admitted costs no
 * lookups at all, which is the same reason the image gate admits a whole set before
 * preparing any of it.
 */
export async function resolveReferences(options: {
  readonly references: CollectedReferences
  readonly resolver: AIReferenceResolver
  readonly settings: ReferenceSettings
  readonly tenantId: string
  readonly schemaName: string
  readonly signal: AbortSignal
}): Promise<ReferenceVerdict> {
  const { resolver, settings, tenantId, schemaName, signal } = options
  const { dialable: references, empty } = options.references

  // THE REQUIRED EMPTIES FIRST, AND THEY REFUSE. The user's decision of 2026-11-23, taking
  // `06-extraction.md` section 8's recommendation on its own words: a required identifier
  // that is empty is an unresolved identifier. It is checked before the budget and before
  // any dial because nothing about it needs the host: the answer is already wrong, and
  // spending a lookup to find that out would charge an operator for the model's omission.
  //
  // It reuses `unresolved` rather than inventing a code. The caller maps that to
  // `reference_unresolved`, a 502 saying the reply is not usable, which is exactly what this
  // is: the difference between "the id names nothing" and "there is no id" is a detail an
  // operator reads, not a different move.
  const missing = empty.find((entry) => entry.required)
  if (missing !== undefined) {
    emitRejection(tenantId, schemaName, {
      rejection: 'unresolved',
      path: missing.path,
      kind: missing.kind.slice(0, AI_GUARD_METADATA_MAX_CHARS),
    })
    return {
      ok: false,
      reason: 'unresolved',
      detail:
        `${missing.path} is a required ${missing.kind} and the answer carries it empty; an ` +
        `identifier the schema requires and the model left blank is unresolved, not absent`,
      at: { path: missing.path, kind: missing.kind },
    }
  }

  // The optional empties, which SHIP and are recorded. Settled without a dial, so they are
  // folded in wherever this function returns `ok`.
  const blanks: readonly ResolvedReference[] = empty.map((entry) => ({
    path: entry.path,
    kind: entry.kind,
    how: 'present_empty',
  }))

  if (references.length === 0) return { ok: true, resolved: blanks }
  if (references.length > settings.maxReferences) {
    emitRejection(tenantId, schemaName, {
      rejection: 'over_budget',
      references: references.length,
      budget: settings.maxReferences,
    })
    return {
      ok: false,
      reason: 'over_budget',
      detail:
        `the answer carries ${references.length} references and this deployment resolves at ` +
        `most ${settings.maxReferences} per answer`,
    }
  }

  const call = await runHostCallback({
    parent: signal,
    timeoutMs: settings.timeoutMs,
    label: 'the reference resolver',
    work: (deadline) =>
      mapWithConcurrency(references, settings.concurrency, async (reference) => ({
        reference,
        resolved: (await resolver(reference, {
          tenantId,
          schemaName,
          signal: deadline,
        })) as unknown,
      })),
  })
  if (!call.ok) {
    // A throw and a deadline really are the same verdict here, for the reason the
    // comment that stood on this `catch` gave: both mean the host's lookup did not
    // answer and an operator's move is the same. What that argument never covered
    // is the third cause, and the three used to be one `catch`.
    return { ok: false, reason: 'unavailable', detail: call.detail, cause: call.cause }
  }
  const outcome = call.value

  for (const entry of outcome) {
    // `!== true` rather than `=== false`: a resolver that answered with something
    // other than a boolean has not said the reference exists, and fail-closed is
    // what the rest of this gate does with every other kind of not-an-answer.
    if (entry.resolved !== true) {
      emitRejection(tenantId, schemaName, {
        rejection: 'unresolved',
        path: entry.reference.path,
        kind: entry.reference.kind.slice(0, AI_GUARD_METADATA_MAX_CHARS),
      })
      return {
        ok: false,
        reason: 'unresolved',
        detail:
          `${entry.reference.path} names a ${entry.reference.kind} that does not resolve for ` +
          `this tenant`,
        at: { path: entry.reference.path, kind: entry.reference.kind },
      }
    }
  }

  return {
    ok: true,
    resolved: [
      ...outcome.map((entry) => ({
        path: entry.reference.path,
        kind: entry.reference.kind,
        how: 'resolved' as const,
      })),
      // The optional blanks ride along, because the trace's job is to record what the gate
      // SAW and a field the model answered with nothing is part of that. Dropping them here
      // would put the fail-open back one layer down from where it was.
      ...blanks,
    ],
  }
}

/**
 * Report a refused answer on the guard rail, once per refusal.
 *
 * Only the two verdicts that are about the ANSWER emit. A resolver that threw or
 * ran past its deadline does not: that is the host's own lookup failing, it
 * reaches the caller as `reference_check_unavailable`, and counting an operator's
 * outage on a guard named for the model's claims is how a dashboard starts
 * telling them to go and read the wrong logs.
 *
 * The metadata is content-free by construction. A path and a kind are the host's
 * own vocabulary, written in its schema; the VALUE the model answered with is
 * exactly the untrusted string that might be somebody's account number, and it
 * has no business on an event bus a host subscribes to for alerting.
 */
function emitRejection(
  tenantId: string,
  schemaName: string,
  metadata: Readonly<Record<string, string | number>>
): void {
  emitAiGuardEvent('guard.ai_reference_unresolved', {
    tenantId,
    metadata: { schema: schemaName.slice(0, AI_GUARD_METADATA_MAX_CHARS), ...metadata },
  })
}
