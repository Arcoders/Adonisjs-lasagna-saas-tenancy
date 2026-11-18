import {
  DEFAULT_AI_PREDICATE_TIMEOUT_MS,
  MAX_AI_PREDICATE_TIMEOUT_MS,
} from '../config/constants.js'
import type { AIExtractConfig } from '../config/define_config.js'
import type { AIFieldPredicate } from '../config/field_predicate.js'
import {
  AI_GUARD_METADATA_LIST_MAX_CHARS,
  AI_GUARD_METADATA_MAX_CHARS,
  emitAiGuardEvent,
} from '../guards/ai_guard_audit.js'
import { composeDeadlineSignal, raceDeadline } from '../runtime/host_deadline.js'

/**
 * Run the host's cross-field rules over a validated answer.
 *
 * A schema says the answer HAS a total and three lines. It cannot say the lines add
 * up to the total, and that is the check which catches a model that read a 3 as an
 * 8: the shape survives the misreading, the arithmetic does not. The satellite has
 * no idea what a total is; what it owns is running somebody else's rule inside the
 * gate rather than after it, which is the difference between refusing an answer and
 * apologising for one.
 *
 * ## Every rule runs, and only then is anything decided
 *
 * Stopping at the first blocking failure would be cheaper and would report less. An
 * operator looking at a refused invoice wants the whole list of rules that failed,
 * because two failures usually name one cause and one failure names three
 * possibilities. The warns have to be collected anyway, so collecting the blocks
 * costs nothing extra.
 *
 * ## In declaration order, sequentially
 *
 * Deliberately NOT the bounded pool the reference gate uses, and the difference is
 * what the two seams touch. A reference lookup goes to the host's database and the
 * answer decides how many there are, so its fan-out has to be bounded against a
 * connection pool. A rule is arithmetic over an object already in memory, and the
 * COUNT is fixed at boot by the deployment rather than by the document. Running them
 * in order makes the report deterministic, which matters when a report is the
 * product.
 *
 * ## One total deadline, raced
 *
 * A rule is not supposed to do I/O, and nothing stops one from doing it anyway. The
 * deadline exists for the rule that consults something, and it is total rather than
 * per-rule because per-rule times the rule count is the real number a client waits
 * through. A rule that hangs degrades to a fail-closed refusal.
 */

/** What one rule did. Content-free: a name and an outcome, never a field value. */
export interface PredicateOutcome {
  readonly name: string
  readonly onFail: 'block' | 'warn'
  /** `true` when the rule held. */
  readonly held: boolean
}

/** What running the set decided, as a verdict rather than a throw. */
export type PredicateVerdict =
  | {
      readonly ok: true
      /** Every rule that ran, in declaration order, including the warns that failed. */
      readonly applied: readonly PredicateOutcome[]
    }
  | {
      readonly ok: false
      readonly reason: 'blocked'
      readonly detail: string
      readonly applied: readonly PredicateOutcome[]
      /** The names of the blocking rules that failed, for the guard and the note. */
      readonly failed: readonly string[]
    }
  | { readonly ok: false; readonly reason: 'unavailable'; readonly detail: string }

export interface PredicateSettings {
  readonly timeoutMs: number
}

/** Clamp the host's number into the bound this package will actually run. */
export function resolvePredicateSettings(extract: AIExtractConfig | undefined): PredicateSettings {
  const value = extract?.predicateTimeoutMs
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { timeoutMs: DEFAULT_AI_PREDICATE_TIMEOUT_MS }
  }
  return { timeoutMs: Math.max(1, Math.min(Math.trunc(value), MAX_AI_PREDICATE_TIMEOUT_MS)) }
}

/**
 * The rules that apply to one schema, in declaration order.
 *
 * A rule naming no schemas applies to all of them, which is right for a rule about
 * shape and wrong for anything arithmetic. Selecting here rather than inside the
 * runner keeps "does this rule apply" out of the deadline: an extraction with no
 * applicable rule must not pay for a timer.
 */
export function selectPredicates(
  predicates: readonly AIFieldPredicate[] | undefined,
  schemaName: string
): readonly AIFieldPredicate[] {
  if (predicates === undefined) return []
  return predicates.filter(
    (predicate) => predicate.schemas === undefined || predicate.schemas.includes(schemaName)
  )
}

/**
 * Run a set of rules over one answer, under the deployment's deadline.
 */
export async function runFieldPredicates(options: {
  readonly predicates: readonly AIFieldPredicate[]
  readonly value: Record<string, unknown>
  readonly settings: PredicateSettings
  readonly tenantId: string
  readonly schemaName: string
  readonly signal: AbortSignal
}): Promise<PredicateVerdict> {
  const { predicates, value, settings, tenantId, schemaName, signal } = options

  if (predicates.length === 0) return { ok: true, applied: [] }

  const { signal: deadline, dispose } = composeDeadlineSignal(signal, settings.timeoutMs)
  let applied: PredicateOutcome[]
  try {
    applied = await raceDeadline(
      async () => {
        const outcomes: PredicateOutcome[] = []
        for (const predicate of predicates) {
          // `!== true` rather than `=== false`: a rule that answered with something
          // other than a boolean has not said the answer is consistent, and
          // fail-closed is what the rest of this gate does with a non-answer.
          const held =
            (await predicate.check(value, { tenantId, schemaName, signal: deadline })) === true
          outcomes.push({ name: predicate.name, onFail: predicate.onFail, held })
        }
        return outcomes
      },
      deadline,
      'field predicate'
    )
  } catch (error) {
    // A rule that threw and a deadline that fired are one verdict. Both mean the set
    // did not finish, so no statement about the answer can be made, and an answer
    // nobody could check does not ship. A rule that throws is a bug in the rule
    // rather than an outage, but the caller's move is the same either way: look at
    // the rule, not at the model.
    return {
      ok: false,
      reason: 'unavailable',
      detail: `a cross-field rule did not answer: ${(error as Error)?.message ?? 'unknown'}`,
    }
  } finally {
    dispose()
  }

  const failed = applied
    .filter((outcome) => !outcome.held && outcome.onFail === 'block')
    .map((outcome) => outcome.name)

  if (failed.length > 0) {
    // Only a BLOCK trips the guard. A warn that failed refuses nothing, and a guard
    // that fires without a refusal is how a reject counter stops meaning rejections,
    // which is the same line the output DLP guard draws between block and observe.
    // The failed warns still reach the caller on `applied`, which is where the audit
    // note is built from.
    emitAiGuardEvent('guard.ai_predicate_failed', {
      tenantId,
      metadata: {
        schema: schemaName.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        rules: failed.join(',').slice(0, AI_GUARD_METADATA_LIST_MAX_CHARS),
        blocked: failed.length,
        ran: applied.length,
      },
    })
    return {
      ok: false,
      reason: 'blocked',
      detail:
        failed.length === 1
          ? `the extracted object fails the rule ${failed[0]}`
          : `the extracted object fails ${failed.length} rules: ${failed.join(', ')}`,
      applied,
      failed,
    }
  }

  return { ok: true, applied }
}
