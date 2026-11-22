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
): readonly AIReference[] {
  const out: AIReference[] = []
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

function collectField(
  node: unknown,
  field: ReferenceField,
  steps: readonly ExtractPathStep[],
  out: AIReference[]
): void {
  const [head, ...rest] = steps
  if (head === undefined) {
    if (typeof node === 'string' && node.length > 0) {
      out.push({ path: field.path, kind: field.kind, value: node })
    }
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
  out: AIReference[]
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
  readonly references: readonly AIReference[]
  readonly resolver: AIReferenceResolver
  readonly settings: ReferenceSettings
  readonly tenantId: string
  readonly schemaName: string
  readonly signal: AbortSignal
}): Promise<ReferenceVerdict> {
  const { references, resolver, settings, tenantId, schemaName, signal } = options

  if (references.length === 0) return { ok: true, resolved: [] }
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
    resolved: outcome.map((entry) => ({
      path: entry.reference.path,
      kind: entry.reference.kind,
    })),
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
