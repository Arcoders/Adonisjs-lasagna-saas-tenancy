import { AI_RESERVED_SSE_EVENTS, type AiReservedSseEvent } from './constants.js'
import type { StreamFragment } from './ai_provider_contract.js'

/**
 * How big a fragment's ANSWER is, as a value only one function can produce.
 *
 * ## The defect, and it is one decision about a type repeated in thirteen findings
 *
 * `StreamFragment` carries the model's bytes in TWO places, `data: string` and
 * `toolCall?: AIToolCall`, and the interface's own docblock gives the reasoning for
 * why the second does not count: `tokens` is 0 on a tool-call frame because "the tool
 * loop intercepts these between rounds and never streams arguments to the client".
 *
 * That is true of the chat loop and FALSE of extraction, where the tool call IS the
 * answer: `ai_extract_controller.ts` pushes `fragment.toolCall` into the object the
 * client is sent. Every bound, inspector and meter in this package was written against
 * `data` alone, so on the extract path the total-answer ceiling counted zero
 * characters, the DLP detectors inspected the empty string, and a host's
 * `redactOutput` hook was handed nothing to mask while the config docblock promised
 * masked extractions.
 *
 * And the reason it stayed invisible is the part worth keeping: the published
 * invariant I8 says output is bounded, its guard is green, and THE GUARD IS CORRECT.
 * `check-ai-invariant-8.mjs` asserts a `validateFragment` bound is WIRED and says in
 * its own header that it delegates the depth of what the validator measures to a
 * behavioural spec. That spec measured `fragment.data`. The invariant was true for one
 * of the type's two carriers and nothing in the chain could notice.
 *
 * ## What is new here, X1 having already landed the measurement
 *
 * `MeasuredFragment` and `measure` (D3-I5) already read the payload off whichever
 * carrier it travels on, and that is what made the extract path's bounds real. What
 * they do NOT do is make the decision TOTAL, in either of the two directions that
 * matter:
 *
 *  - over the CARRIER FIELDS. `measure` is an `if` over one field name, so an eighth
 *    field added to `StreamFragment` the way `toolCall` was added is invisible to it.
 *    {@link FRAGMENT_CARRIERS} is keyed on `keyof StreamFragment`, which the interface
 *    closes, so the new field does not compile until somebody says whether it holds
 *    the answer.
 *  - over the FRAME VOCABULARY. The event-to-answer decision was an inline predicate
 *    at each reader: `event === DEFAULT_EVENT || event === 'tool_call'` in the one-shot
 *    collector, a `fragment.event === 'tool_call'` pair in the pipeline, and nothing in
 *    the output gate. {@link ANSWER_PAYLOAD_BY_EVENT} is one table over
 *    `AI_RESERVED_SSE_EVENTS`, so a reserved event added without a decision does not
 *    compile either.
 *
 * ## The brand, and what it does and does not buy
 *
 * `number` is not assignable to {@link FragmentChars}, so a bound whose parameter is
 * one cannot be fed `fragment.data.length`, and it cannot be fed the destructured
 * spelling `data.length` either, which `sources_frame.ts` shows is already in the
 * tree: it is the TYPE of the expression that fails and not its spelling.
 *
 * It does not survive a cast, and that is stated rather than claimed away. `as` asks
 * only for sufficient overlap and a brand on a primitive gives it, which is the same
 * hole `AdmittedPayload`, `StreamTimeoutMs` and `SeamProblem` have, and a claim of the
 * opposite about a private field was refuted by a plant in D12.
 * `check-ai-fragment-chars-mint.mjs` is what reads for the cast.
 *
 * ## HONEST LIMIT, AND IT IS THE WHOLE PREREQUISITE
 *
 * This bounds the ANSWER, not the WIRE. The bytes are resident in `block.args`, in
 * `existing.args` and in the frame parser's buffer before a fragment exists, so
 * nothing here prevents an OOM. That is why `05-egress.md`'s D1-I1 had to land first:
 * on its own, this installs a bound that makes the obvious regression spec pass over
 * four live wire defects.
 */
declare const FRAGMENT_CHARS: unique symbol

/**
 * The size of a fragment's answer payload, in characters.
 *
 * Assignable TO `number`, so arithmetic and comparisons are unaffected; a plain
 * `number` is not assignable to it, which is what makes a bound reading
 * `fragment.data.length` directly not compile.
 */
export type FragmentChars = number & { readonly [FRAGMENT_CHARS]: 'chars' }

/**
 * What one field of a {@link StreamFragment} is: part of the answer, or metadata.
 *
 * A discriminated entry rather than a boolean, so the `metadata` arm has to say WHY.
 * The reason is the whole content of the decision for seven of the eight fields, and a
 * boolean table would record the conclusion while losing the argument that produced
 * it, which is how `tokens: 0` on a tool-call frame came to be read as "this frame
 * carries nothing" instead of "this frame's generation was metered elsewhere".
 */
export type CarrierRule =
  | { readonly kind: 'payload'; readonly chars: (fragment: StreamFragment) => number }
  | { readonly kind: 'metadata'; readonly reason: string }

/**
 * Every field of a fragment, classified.
 *
 * Keyed on `keyof StreamFragment`, so an EIGHTH field added the way `toolCall` was
 * added is a compile error here until somebody decides whether it carries the answer.
 * That is the one control in this invariant the compiler enforces by itself, and it is
 * the direction the defect actually arrived from: `toolCall` was added to the interface
 * and every bound in the package kept measuring `data`.
 */
export const FRAGMENT_CARRIERS: Record<keyof StreamFragment, CarrierRule> = {
  data: { kind: 'payload', chars: (fragment) => fragment.data.length },
  /**
   * A COUNT AND NOT THE STRING, which is D3-I1's guard and not a style choice.
   *
   * `check-ai-answer-minted.mjs` holds the three modules allowed to read `.toolCall`,
   * because an extraction's answer travels on that carrier and a module that can hold
   * the string is a module that can capture the answer BESIDE the gate. This one went
   * red on its first register run, and the answer is not a fourth exemption written as
   * widely as the other three: a rule returning a LENGTH cannot capture anything, so
   * no answer string ever leaves this module and the declared row says exactly that.
   */
  toolCall: { kind: 'payload', chars: (fragment) => fragment.toolCall?.arguments.length ?? 0 },
  tokens: {
    kind: 'metadata',
    reason:
      'the generation COST of this fragment, not its content. It is 0 on a tool-call ' +
      'frame because the usage fragment meters that round, and reading that zero as ' +
      '"this frame carries nothing" is the misreading this whole rail repairs',
  },
  id: {
    kind: 'metadata',
    reason:
      'a monotonic SSE id for Last-Event-ID resume, stamped per connection by the ' +
      'writer. It is ours and never the model’s',
  },
  event: {
    kind: 'metadata',
    reason:
      'the frame NAME, which selects which carriers hold the answer rather than being ' +
      'one of them. See ANSWER_PAYLOAD_BY_EVENT',
  },
  stopReason: {
    kind: 'metadata',
    reason:
      'the model’s own stop disposition, read by the spine and never written to a ' +
      'socket. A stop frame’s `data` is the vendor’s word for it, which the ' +
      'classifier sanitizes, and neither is answer text',
  },
  modelVersion: {
    kind: 'metadata',
    reason:
      'provider metadata the spine records once and bounds at the seam, read off the ' +
      'RAW fragment before the gate so a redactor cannot erase which model answered',
  },
}

/**
 * Which carriers hold the answer, per reserved frame name.
 *
 * Total over `AI_RESERVED_SSE_EVENTS`, so a reserved event added without a decision
 * does not compile. Every entry names fields of `StreamFragment`, so a carrier renamed
 * does not compile either.
 *
 * **THE EMPTY ARRAYS ARE THE DECISIONS, not the absence of one**, and each is the same
 * decision the allow-list in the one-shot collector already made in prose: a control
 * frame is not part of the answer. `sources` carries retrieval provenance built by
 * this library from the tenant's own corpus keys; `tool_confirmation_required` carries
 * a LIVE capability token, which is the one frame that must never be folded into
 * persisted text; `ready` and `payload` belong to the companion stream, which does not
 * go through this spine at all; `error` carries a code; `usage` carries a token count;
 * and `stop` carries the vendor's stop word.
 *
 * **A HOST'S UNLISTED EVENT IS A MISS AND CONTRIBUTES NOTHING**, which keeps the
 * shipped ALLOW-list direction: a deny-list would make every event added later part of
 * the answer until somebody remembered otherwise, and that sentence is
 * `one_shot.ts`'s, from before this table existed.
 */
export const ANSWER_PAYLOAD_BY_EVENT: Record<
  AiReservedSseEvent,
  readonly (keyof StreamFragment)[]
> = {
  token: ['data'],
  tool_call: ['toolCall'],
  usage: [],
  stop: [],
  tool_confirmation_required: [],
  sources: [],
  ready: [],
  payload: [],
  error: [],
}

const RESERVED = new Set<string>(AI_RESERVED_SSE_EVENTS)

/**
 * Whether a frame name is one this package reserves.
 *
 * A `Set` and not an object lookup, which is the posture `classifyStopReason` already
 * takes ten lines from where this rail's sibling found a trusted object-literal
 * lookup on a host-supplied key: `event` is a `string` a host provider controls, so
 * `ANSWER_PAYLOAD_BY_EVENT[event]` on a raw value would answer for `constructor`.
 */
export function isReservedSseEvent(event: string): event is AiReservedSseEvent {
  return RESERVED.has(event)
}

/**
 * THE MINT. How many characters of answer this fragment carries.
 *
 * It is the only producer of a {@link FragmentChars}, so every bound that reads an
 * answer size reads this number and no bound can compute one another way. The two
 * `Record`s above are what make it total: the event selects the carriers, each carrier
 * knows how to read itself, and a field or an event nobody classified does not compile.
 *
 * `DEFAULT_EVENT` is applied here rather than at each caller, because a fragment with
 * no `event` is a prose frame and three readers were each remembering to say so.
 */
export function fragmentPayloadChars(fragment: StreamFragment): FragmentChars {
  const event = fragment.event ?? 'token'
  if (!isReservedSseEvent(event)) return 0 as FragmentChars
  let total = 0
  for (const field of ANSWER_PAYLOAD_BY_EVENT[event]) {
    const rule = FRAGMENT_CARRIERS[field]
    // The `metadata` arm is unreachable from a correct table and is handled rather
    // than asserted away: the alternative is a cast, and a cast is the one thing the
    // brand cannot survive. A table row that named a metadata field would contribute
    // zero here instead of measuring a token count as answer text.
    if (rule.kind === 'payload') total += rule.chars(fragment)
  }
  return total as FragmentChars
}

/**
 * An answer size of zero, for a running total that has not started.
 *
 * It exists because `0 as FragmentChars` at a call site is a cast, and the scan is
 * right to refuse one: a cast is how a forged size enters, and a guard that admitted
 * "but this one is obviously fine" would admit every one that looked fine. Two readers
 * keep a running total, the one-shot collector and the tool loop's retention, and
 * neither needs to know how to make a brand.
 */
export const NO_ANSWER_CHARS = 0 as FragmentChars

/**
 * Add two minted sizes, which is still a minted size.
 *
 * THE ARITHMETIC BELONGS WITH THE BRAND and the scan is what said so. Both running
 * totals were written as `(total + chars) as FragmentChars`, which is a cast outside the
 * minting module: correct in fact, and indistinguishable from the forged one the rule
 * exists to refuse. A sum of two values the mint produced is one the mint can produce,
 * so it does.
 */
export function addFragmentChars(a: FragmentChars, b: FragmentChars): FragmentChars {
  return (a + b) as FragmentChars
}

/**
 * Whether this frame carries any answer at all, which is the predicate the one-shot
 * collector used to spell inline.
 *
 * It reads the same table the mint does, so "is this part of the answer" and "how much
 * of it is there" can never disagree, which they could while one was a predicate at a
 * call site and the other was a field read.
 */
export function carriesAnswer(fragment: StreamFragment): boolean {
  const event = fragment.event ?? 'token'
  return isReservedSseEvent(event) && ANSWER_PAYLOAD_BY_EVENT[event].length > 0
}
