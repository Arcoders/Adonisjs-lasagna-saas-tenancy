import {
  AI_TOOL_ARGS_SUMMARY_MAX_CHARS,
  DEFAULT_AI_REVIEW_TIMEOUT_MS,
  MAX_AI_REVIEW_TIMEOUT_MS,
} from '../config/constants.js'
import type { AIExtractConfig } from '../config/define_config.js'
import type { AIExtractReviewContext, AIExtractReviewRule } from '../config/review_rule.js'
import {
  AI_GUARD_METADATA_LIST_MAX_CHARS,
  AI_GUARD_METADATA_MAX_CHARS,
  emitAiGuardEvent,
} from '../guards/ai_guard_audit.js'
import { runHostCallback, type HostCallFailure } from '../runtime/host_deadline.js'
import { boundedHumanText, type WholeHumanText } from '../runtime/human_text.js'

/**
 * Decide whether a validated answer may ship, or has to wait for a person.
 *
 * The two gates before this one judge the ANSWER: does the identifier exist, do the
 * lines add up. This one judges nothing about the answer at all. It asks the
 * deployment a question only the deployment can answer, which is whether a number
 * this size is one it posts without somebody looking. That is why a rule failing here
 * is not a defect being caught, and why the answer is held rather than refused: there
 * is nothing wrong with it, it simply is not ours to release yet.
 *
 * ## Every rule runs, then one decision
 *
 * Same shape as the cross-field rules next door and for the same reason: a person
 * looking at a held extraction wants the whole list of reasons it was held, because
 * two reasons usually name one cause. Stopping at the first would report less for no
 * saving worth having.
 *
 * ## Its own deadline, deliberately not the one the cross-field rules share
 *
 * A rule that hangs must not decide the verdict for a rule of the other kind. A
 * blocking cross-field rule that times out means the answer could not be checked and
 * is refused; a review rule that times out means we do not know whether a person is
 * needed, which is also a refusal but a different one, addressed to a different
 * person. Sharing one raced deadline would let either failure wear the other's name.
 *
 * ## The sentence is the control
 *
 * `summarize` runs host code over the host's own object, and the string it returns is
 * the only thing standing between a person and their agreement. A summarizer that
 * throws or returns nothing refuses rather than showing a blank somebody might wave
 * through, which is exactly the posture `renderActionSummary` takes on the tool path
 * and for exactly the same reason: an instruction hidden in a document must never get
 * to author its own approval prompt.
 */

/** One rule that fired, and the sentence its host wrote for the person deciding. */
export interface ReviewDemand {
  /** The rule's declared name. Host vocabulary, safe to record and to show. */
  readonly rule: string
  /**
   * The host-rendered line a person reads before releasing the document. Never model prose,
   * and WHOLE: the brand travels from the mint to this field, so a reader of a demand holds a
   * sentence that was never shortened. It said "bounded" before D4-I4 and the word was doing
   * two jobs: bounded by refusal is what it is now, bounded by truncation is what it was.
   */
  readonly summary: WholeHumanText
}

/** What running the rules decided, as a verdict rather than a throw. */
export type ReviewVerdict =
  | { readonly ok: true; readonly required: false }
  | { readonly ok: true; readonly required: true; readonly demands: readonly ReviewDemand[] }
  | {
      readonly ok: false
      readonly reason: 'unavailable'
      readonly detail: string
      /** Which of the three things happened. See the reference gate's own field. */
      readonly cause: HostCallFailure
    }

export interface ReviewSettings {
  readonly timeoutMs: number
}

/** Clamp the host's number into the bound this package will actually run. */
export function resolveReviewSettings(extract: AIExtractConfig | undefined): ReviewSettings {
  const value = extract?.reviewTimeoutMs
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { timeoutMs: DEFAULT_AI_REVIEW_TIMEOUT_MS }
  }
  return { timeoutMs: Math.max(1, Math.min(Math.trunc(value), MAX_AI_REVIEW_TIMEOUT_MS)) }
}

/**
 * The rules that apply to one schema, in declaration order.
 *
 * Selecting here rather than inside the runner keeps "does this rule apply" out of the
 * deadline, so an extraction with no applicable rule does not pay for a timer. A rule
 * naming no schemas applies to all of them, and boot has already refused a rule that
 * names one this deployment never declared.
 */
export function selectReviewRules(
  rules: readonly AIExtractReviewRule[] | undefined,
  schemaName: string
): readonly AIExtractReviewRule[] {
  if (rules === undefined) return []
  return rules.filter((rule) => rule.schemas === undefined || rule.schemas.includes(schemaName))
}

/**
 * Run a set of review rules over one answer, under the deployment's deadline.
 */
export async function runReviewRules(options: {
  readonly rules: readonly AIExtractReviewRule[]
  readonly value: Record<string, unknown>
  readonly settings: ReviewSettings
  readonly tenantId: string
  readonly schemaName: string
  readonly signal: AbortSignal
}): Promise<ReviewVerdict> {
  const { rules, value, settings, tenantId, schemaName, signal } = options

  if (rules.length === 0) return { ok: true, required: false }

  const call = await runHostCallback({
    parent: signal,
    timeoutMs: settings.timeoutMs,
    label: 'an extraction review rule',
    work: async (deadline) => {
      const context: AIExtractReviewContext = { tenantId, schemaName, signal: deadline }
      const fired: ReviewDemand[] = []
      for (const rule of rules) {
        // `=== true` rather than `!== false`: a rule that answered with something
        // other than a boolean has not said a person is needed, and it has not said
        // one is unnecessary either. Reading a non-answer as "no review" is the one
        // reading that ships the answer, so the non-answer becomes a throw below.
        const answer = await rule.when(value, context)
        if (typeof answer !== 'boolean') {
          throw new Error(`the rule ${rule.name} answered with something other than a boolean`)
        }
        if (answer) fired.push({ rule: rule.name, summary: renderSummary(rule, value, context) })
      }
      return fired
    },
  })
  if (!call.ok) {
    // A rule that threw, a summarizer that refused, and a deadline that fired are one
    // verdict, which is what the `catch` here already argued: all three mean the set
    // did not finish, so nothing can be said about whether a person is needed. The
    // fourth thing that `catch` answered for was a client going away, and that one is
    // not the host's code failing, so it stops being reported as a 503 about their
    // rail. The cause rides on the verdict and the controller chooses the code.
    return { ok: false, reason: 'unavailable', detail: call.detail, cause: call.cause }
  }
  const demands = call.value

  if (demands.length === 0) return { ok: true, required: false }

  // The answer is being withheld, which is a refusal to release and therefore trips a
  // guard, the same line the cross-field rules draw between blocking and observing.
  // The metadata carries rule NAMES, which are host vocabulary, and never the summary:
  // the summary is written for a person about a specific document, and a guard event
  // goes somewhere with a different audience and a much longer memory.
  emitAiGuardEvent('guard.ai_extraction_review_required', {
    tenantId,
    metadata: {
      schema: schemaName.slice(0, AI_GUARD_METADATA_MAX_CHARS),
      rules: demands
        .map((demand) => demand.rule)
        .join(',')
        .slice(0, AI_GUARD_METADATA_LIST_MAX_CHARS),
      held: demands.length,
      ran: rules.length,
    },
  })

  return { ok: true, required: true, demands }
}

/**
 * Render one rule's sentence, fail-closed and WHOLE OR REFUSED.
 *
 * A throw here is caught by the runner and becomes the same `unavailable` verdict a
 * hanging rule produces, because both mean the same thing to a caller: this extraction
 * could not be decided about. That is why this site keeps a plain `throw` where the tool
 * site emits `guard.ai_tool_action_disabled`: D4-I4's two refusal mappings are stated
 * separately because a uniform claim was false here, the runner already owning the
 * translation.
 *
 * IT USED TO TRUNCATE AND THIS WAS THE UNFILED MIRROR of `tool_gate.ts:343`. Bounded to the
 * ceiling a tool's argument summary uses so one host's essay cannot become the payload of
 * every held extraction, which is a real reason and was being served the wrong way: the
 * person reviewing a held extraction was shown a sentence cut off mid-clause and asked to
 * decide about it. Over the bound is now a refusal, and the return type is branded so
 * restoring the slice does not compile.
 */
function renderSummary(
  rule: AIExtractReviewRule,
  value: Record<string, unknown>,
  context: AIExtractReviewContext
): WholeHumanText {
  const verdict = boundedHumanText(rule.summarize(value, context))
  if (verdict.kind === 'whole') return verdict.text
  if (verdict.reason === 'over_bound') {
    throw new Error(
      `the rule ${rule.name} produced more than ${AI_TOOL_ARGS_SUMMARY_MAX_CHARS} characters, ` +
        'and a sentence a person reads before releasing a held document is shown whole or not ' +
        'at all'
    )
  }
  throw new Error(`the rule ${rule.name} produced no sentence for a person to read`)
}
