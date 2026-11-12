import { AI_TOOL_ARGS_SUMMARY_MAX_CHARS } from '../config/constants.js'

/**
 * Text a human is shown in order to authorize an effect: whole, or refused.
 *
 * WHAT WAS WRONG, AND IT WAS THE SAME MISTAKE IN TWO PLACES. Both renderers bounded their
 * output by TRUNCATING it, so a host whose summarizer ran long handed the person a sentence cut
 * off mid-clause and the person approved it. The documented bound was in a docblock
 * (`define_config.ts`), the truncation was in the code, and nothing connected the two: the
 * decision a human makes is only as good as what they are shown, and half a sentence about a
 * refund is worse than no sentence, because no sentence refuses.
 *
 * WHY A BRAND AND NOT A SCAN. The first draft of D4-I4 asked for a scan over any `slice(` on a
 * value flowing to a summary field, which is dataflow a regex cannot compute and would have had
 * to exclude seven unrelated `.slice(0, 64)` calls in the same file. The brand is on the TYPE,
 * so `renderActionSummary` returning `text.slice(0, MAX)` returns a plain `string` and does not
 * compile, and identically so for `substring`, for a one-line helper, and for anything else
 * somebody writes to shorten it. The spelling does not matter, which is the whole point.
 *
 * WHAT IT DOES NOT CLOSE. A cast reaches the brand from anywhere, which is true of every brand
 * and is why `check-ai-invariant-17.mjs` exists: no cast to `WholeHumanText` outside this
 * module, plus an anti-inert check that the mint has callers. And nothing here judges whether
 * the text is HONEST, only that it is whole; the summary being host code over validated
 * arguments is what keeps model prose out of it, and that is `assertActionAllowed`'s subject.
 */
declare const WHOLE_HUMAN_TEXT: unique symbol

/**
 * A string that reached its reader entire.
 *
 * `declare const` rather than a real `Symbol`, which is the opposite of the choice
 * `wire_budget.ts` made and for the opposite reason: that brand CARRIES a budget and so has to
 * exist at runtime, while this one carries nothing and the value is a plain string every
 * consumer concatenates, logs and sends over the wire. A real symbol key would mean a wrapper
 * object, and then every reader would have to unwrap it, which is a cost paid at every call
 * site for a claim the type already makes.
 */
export type WholeHumanText = string & { readonly [WHOLE_HUMAN_TEXT]: 'boundedHumanText' }

/** Why a human-facing text was refused. Closed, so a reason without a message does not compile. */
export const HUMAN_TEXT_REFUSALS = ['not_a_string', 'empty', 'over_bound'] as const

export type HumanTextRefusal = (typeof HUMAN_TEXT_REFUSALS)[number]

/** The verdict. A refusal names its reason; the caller decides what to throw. */
export type HumanTextVerdict =
  | { readonly kind: 'whole'; readonly text: WholeHumanText }
  | { readonly kind: 'refused'; readonly reason: HumanTextRefusal }

/**
 * The ONE mint. It admits text that is already whole and refuses everything else; it never
 * shortens, which is the invariant rather than an implementation note.
 *
 * The bound is {@link AI_TOOL_ARGS_SUMMARY_MAX_CHARS} and it is the number
 * `define_config.ts` documents to hosts, read from the same constant rather than repeated, so
 * the documented bound and the enforced bound cannot drift.
 */
export function boundedHumanText(value: unknown): HumanTextVerdict {
  if (typeof value !== 'string') return { kind: 'refused', reason: 'not_a_string' }
  if (value.trim().length === 0) return { kind: 'refused', reason: 'empty' }
  if (value.length > AI_TOOL_ARGS_SUMMARY_MAX_CHARS) {
    return { kind: 'refused', reason: 'over_bound' }
  }
  return { kind: 'whole', text: value as WholeHumanText }
}
