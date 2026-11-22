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
import { runHostCallback, type HostCallFailure } from '../runtime/host_deadline.js'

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

/**
 * What a rule said about the answer, as a three-member domain.
 *
 * `no_answer` is the member that did not exist, and its absence is the defect. A
 * host rule is typed `=> boolean | Promise<boolean>`, and a JavaScript function
 * whose branch lost its `return` resolves `undefined`, which is not a boolean and
 * is not a verdict either. The gate read `(await check(...)) === true`, so every
 * non-answer became `false`: a rule that never ran its comparison was recorded as
 * a rule that FAILED, in an append-only derivation trace, and on an
 * `onFail: 'warn'` rule the answer then shipped carrying that record.
 */
export const PREDICATE_ANSWERS = ['held', 'failed', 'no_answer'] as const

/** One of {@link PREDICATE_ANSWERS}. */
export type PredicateAnswer = (typeof PREDICATE_ANSWERS)[number]

/**
 * The ONLY producer of a {@link PredicateAnswer}.
 *
 * A host rule's return value is `unknown` as far as this package is concerned,
 * whatever its declared type says, so this is where the three cases are decided
 * once. `true` and `false` are the rule's own words; anything else, `undefined`
 * included, is the rule not having answered, which is a different thing from the
 * answer being no.
 */
export function readHostAnswer(returned: unknown): PredicateAnswer {
  if (returned === true) return 'held'
  if (returned === false) return 'failed'
  return 'no_answer'
}

/**
 * Whether a rule declared `onFail: 'block'` refuses the answer on this verdict.
 *
 * Total over {@link PredicateAnswer}, so a fourth member has to be decided here
 * rather than falling on whichever side a boolean test happened to put it. And
 * `no_answer` is `true`, which is the posture being PRESERVED rather than changed:
 * before the rename a non-answer arrived as `held: false` and blocked, and a block
 * rule exists to refuse what it has not cleared. Writing `answer === 'failed'`
 * here reads better and is fail-OPEN, which is the one way this rename could have
 * made a host worse off.
 *
 * What the rename does change is the `warn` rule and the trace: a warn that never
 * answered stops being recorded as a warn that failed.
 */
const REFUSES_A_BLOCK: Record<PredicateAnswer, boolean> = {
  held: false,
  failed: true,
  no_answer: true,
}

/**
 * What one rule did. Content-free: a name and an outcome, never a field value.
 *
 * THE FIELD IS RENAMED AND THE RENAME IS THE FORCING CONSTRUCT, because widening
 * the boolean is not one: `AIFieldPredicateCheck` returns `boolean`, so
 * `outcome.value === true` would keep typechecking exactly as it does today. Only
 * a field name that no longer exists makes every existing read fail to resolve,
 * which is what forces the one-time revisit of all of them.
 */
export interface PredicateOutcome {
  readonly name: string
  readonly onFail: 'block' | 'warn'
  /** What the rule said. See {@link PredicateAnswer}; `no_answer` is not `failed`. */
  readonly verdict: PredicateAnswer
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
  | {
      readonly ok: false
      readonly reason: 'unavailable'
      readonly detail: string
      /** Which of the three things happened. See the reference gate's own field. */
      readonly cause: HostCallFailure
    }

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

  const call = await runHostCallback({
    parent: signal,
    timeoutMs: settings.timeoutMs,
    label: 'a cross-field rule',
    work: async (deadline) => {
      const outcomes: PredicateOutcome[] = []
      for (const predicate of predicates) {
        // Through `readHostAnswer`, which is the only producer: a rule that
        // answered with something other than a boolean has NOT said the answer is
        // inconsistent, and `=== true` recorded exactly that for it.
        const returned: unknown = await predicate.check(value, {
          tenantId,
          schemaName,
          signal: deadline,
        })
        outcomes.push({
          name: predicate.name,
          onFail: predicate.onFail,
          verdict: readHostAnswer(returned),
        })
      }
      return outcomes
    },
  })
  if (!call.ok) {
    // A rule that threw and a deadline that fired are one verdict, for the reason
    // the comment on this `catch` gave: both mean the set did not finish, so no
    // statement about the answer can be made. The caller's move is the same for
    // those two. It is NOT the same for a client that went away, and that was the
    // third thing this one `catch` answered for.
    return { ok: false, reason: 'unavailable', detail: call.detail, cause: call.cause }
  }
  const applied = call.value

  const failed = applied
    .filter((outcome) => REFUSES_A_BLOCK[outcome.verdict] && outcome.onFail === 'block')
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

  // A RULE THAT NEVER ANSWERED, ON A PATH THAT SHIPS THE ANSWER. The block case is
  // gone by here: it refused above, like it always did. What is left is a `warn`
  // rule, or a rule on an answer nothing blocked, that returned something other
  // than a boolean, and the shipped behaviour for that was to record `held: false`
  // and say nothing: the rule's author read their comparison as having run and come
  // out false, when it had not run at all. A branch that lost its `return` is the
  // ordinary way to get here and it is invisible from the outside, so the one thing
  // that makes it findable is this event.
  const silent = applied.filter((outcome) => outcome.verdict === 'no_answer').map((o) => o.name)
  if (silent.length > 0) {
    emitAiGuardEvent('guard.ai_predicate_no_answer', {
      tenantId,
      metadata: {
        schema: schemaName.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        rules: silent.join(',').slice(0, AI_GUARD_METADATA_LIST_MAX_CHARS),
        silent: silent.length,
        ran: applied.length,
      },
    })
  }

  return { ok: true, applied }
}
