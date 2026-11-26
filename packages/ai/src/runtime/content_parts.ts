/**
 * The one constructor that can mint an {@link AIMessage}, and the projection
 * that keeps its two content representations from ever disagreeing.
 *
 * A message carries `content` (a string, forever) and optionally `parts` (the
 * full ordered content). Invariant I14 says `content` is always the textual
 * projection of `parts`. That invariant is worth something only if it cannot be
 * violated by accident, so it is enforced by construction: `aiMessage()` derives
 * `content` and refuses to be handed one alongside `parts`, and
 * `check-ai-invariant-14` fails the build on an object literal that carries a
 * `parts` key anywhere else in the package.
 *
 * Why a projection rather than a `string | AIContentPart[]` union on `content`:
 * eight call sites measure `content.length` and every one of them is asking how
 * much TEXT this request holds. A union would have made all eight wrong at once
 * and left a window where half the package understood the new shape and half did
 * not. The projection leaves them correct and untouched.
 */
import type {
  AIContentPart,
  AIImagePart,
  AIMessage,
  AITextPart,
  AIToolCall,
} from '../config/ai_provider_contract.js'
// TYPE-ONLY, so no runtime edge is added. `AI_MODULE_GRAPH` gives `runtime` exactly `config`, and
// the layering walker skips `import type` by construction, because counting an annotation would
// make the manifest declare every one of them; its own spec pins that direction by name. The
// brand's VALUE never crosses: M1's constructor stays in `images/` with the bounds it reads.
import type { AdmittedImagePart } from '../images/image_gate.js'

/**
 * The textual projection of an ordered part list: every text part, in order,
 * concatenated with no separator.
 *
 * No separator because this string is a MEASUREMENT, not a rendering. When a
 * message has parts, the provider serializes the parts and never this string;
 * what reads it are the bounds and the budgets, and inserting characters they
 * would then charge for would be inventing prompt out of formatting.
 *
 * An image contributes nothing. It is not text, so counting it as text would
 * overstate every bound it touches, and giving it a placeholder would tell the
 * injection classifier and the output window that they had inspected something
 * they are structurally unable to read.
 */
export function projectPartsText(parts: readonly AIContentPart[]): string {
  let text = ''
  for (const part of parts) {
    if (part.kind === 'text') text += part.text
  }
  return text
}

/** Named options, per the seam rule: a field added in three years is not a break. */
export interface AiMessageOptions {
  readonly role: AIMessage['role']
  /** The turn's text. Required unless `parts` is given, in which case it is derived. */
  readonly content?: string
  /**
   * The full ordered content. Mutually exclusive with `content`.
   *
   * **NARROWED BY M1 OF `16-images.md`, AND THIS IS THE PUBLISHED BREAK.** It was
   * `readonly AIContentPart[]`, so any object with `kind: 'image'` was a message part and an image
   * could reach a provider having passed nothing. An image part now has to carry the brand only
   * `admitPreparedPart` can mint, which makes `parts.push({ kind: 'image', ... })` a compile error
   * at the push and `aiMessage({ role: 'user', parts })` a second one, and it reaches the extract
   * rail, the chat rail and the rail nobody has written yet without naming any of them.
   *
   * `AIImagePart` is unchanged and a host that only READS parts is unaffected, a branded part being
   * assignable to it. What stops compiling is a host minting its own `AIImagePart` and passing it
   * here, and its route is `admitPreparedPart`, published alongside.
   */
  readonly parts?: readonly (AITextPart | AdmittedImagePart)[]
  /** Server-authored, on the assistant round that invoked tools. */
  readonly toolCalls?: readonly AIToolCall[]
  /** Server-authored, on a `role: 'tool'` result turn. */
  readonly toolCallId?: string
}

/**
 * Build a message with `content` and `parts` guaranteed to agree.
 *
 * Passing both is refused rather than reconciled. A caller who has text and an
 * image has two parts, and letting them hand in a `content` that merely happens
 * to match today is how the two representations drift apart tomorrow. Passing
 * an empty `parts` is refused for the same reason: a turn with nothing in it is
 * a caller bug, not a turn.
 *
 * The optional fields are omitted rather than set to `undefined`, because
 * `exactOptionalPropertyTypes` distinguishes the two and the audit and
 * idempotency layers hash these objects.
 */
export function aiMessage(options: AiMessageOptions): AIMessage {
  const { role, content, parts, toolCalls, toolCallId } = options

  let text: string
  if (parts === undefined) {
    if (typeof content !== 'string') {
      throw new TypeError('aiMessage: a message without parts must be given a string content')
    }
    text = content
  } else {
    if (content !== undefined) {
      throw new TypeError(
        'aiMessage: pass content or parts, never both; with parts, content is derived (I14)'
      )
    }
    if (parts.length === 0) {
      throw new TypeError('aiMessage: parts must not be empty; a text-only turn passes content')
    }
    text = projectPartsText(parts)
  }

  return {
    role,
    content: text,
    ...(parts === undefined ? {} : { parts }),
    ...(toolCalls === undefined ? {} : { toolCalls }),
    ...(toolCallId === undefined ? {} : { toolCallId }),
  }
}

/** Narrow a part to text. Exported so a host reads parts without an exhaustive switch. */
export function isTextPart(part: AIContentPart): part is AITextPart {
  return part.kind === 'text'
}

/** Narrow a part to an image. Exported for the same reason as {@link isTextPart}. */
export function isImagePart(part: AIContentPart): part is AIImagePart {
  return part.kind === 'image'
}

/**
 * Every image part of a message, in order, or an empty array for a turn that has
 * none. The cost estimator and the vision gate both need exactly this, and
 * neither should have to know that `parts` may be absent.
 *
 * ## THE ONE NAMED EXEMPTION IN M1'S SCAN, AND ITS SOUNDNESS ARGUMENT
 *
 * `AIMessage.parts` is `readonly AIContentPart[]`, because that type is the PROVIDER contract and
 * an adapter reads a part rather than minting one. What narrows is {@link AiMessageOptions.parts},
 * the constructor's input. So the cast below is sound exactly while `aiMessage()` is the only way
 * to mint a message carrying parts: every image part in any `AIMessage` in this package came
 * through that constructor, whose options type admits no unbranded one.
 *
 * **SO THIS GUARD DEPENDS ON ANOTHER GUARD AND SAYS SO.** `check-ai-invariant-14.mjs` is what holds
 * the sole-constructor rule, by reddening on an object literal carrying a `parts:` key anywhere
 * else in the package, and `check-ai-image-single-admission.mjs` asserts that rule still exists
 * rather than assuming it. If invariant 14 is ever weakened, this cast becomes a claim about
 * nothing, and the second scan is what makes that a red run instead of a silent one.
 *
 * ONE CAST AND NOT TWO: `requestImageParts` is built from this function rather than casting again,
 * which is why the exemption is a line and not a file.
 */
export function messageImageParts(message: AIMessage): readonly AdmittedImagePart[] {
  if (message.parts === undefined) return []
  return message.parts.filter(isAdmittedImagePart)
}

/**
 * The narrowing M1's scan names as its one exemption, and it is a PREDICATE rather than a cast.
 *
 * A type predicate is an unchecked claim exactly like `as`, so the scan holds both routes and
 * exempts this one line, with the argument above it: the only mint of a parts-bearing message is
 * `aiMessage()`, whose options type admits no unbranded image part, so every image part in any
 * `AIMessage` here came through the admission. Written as a predicate and not as
 * `as unknown as readonly AdmittedImagePart[]` because the compiler at least checks that the
 * asserted type is a SUBTYPE of what it narrows from, which the double cast does not, and because
 * a line that reads as a narrowing is a line a reviewer can judge.
 *
 * Module private: {@link isImagePart} stays the published predicate, because a host reading parts
 * is reading `AIContentPart` and has no business with the brand.
 */
function isAdmittedImagePart(part: AIContentPart): part is AdmittedImagePart {
  return part.kind === 'image'
}

/** Every image part across a whole request, in message order then part order. */
export function requestImageParts(messages: readonly AIMessage[]): readonly AdmittedImagePart[] {
  const images: AdmittedImagePart[] = []
  for (const message of messages) images.push(...messageImageParts(message))
  return images
}

/**
 * What one field of a re-sent {@link AIMessage} costs, which is C2 (D2-I2)'s ruler.
 *
 * ## The defect it measures, and what it deliberately does not
 *
 * The tool loop re-sends every turn it appended on every later round, and the vendor
 * charges input on each one. It counted `assistantTurn.content.length` and omitted the
 * `toolCalls` it re-sends on the SAME turn, so a round whose tool call carried four
 * thousand characters of arguments settled as a round that carried none. That is the
 * under-recording half of this invariant's fail posture.
 *
 * ## WHY THIS IS A FIELD-BY-FIELD TABLE AND NOT ONE RULER OVER THE MESSAGE
 *
 * The first design of this invariant proposed `promptCharsOf` as "one ruler" folding
 * every field in, and it walked straight into INVARIANT I14. `content` IS the textual
 * projection of `parts`, so a total that counted both would double-count every text
 * part, and an image part contributes no text DELIBERATELY, so folding `parts` in would
 * price a base64 payload as prompt characters and change the cost reservation for every
 * vision request by orders of magnitude. The proposal was withdrawn whole.
 *
 * The instructive part is which argument walked into the wall: it was TOTALITY. The
 * first design demanded the meter account for every field, and the one field it must
 * deliberately skip was the one a shipped invariant had already decided. So the table
 * is total and the exclusions carry their reasons, which is the only form in which
 * "account for every field" and I14 are both true.
 */
export type TurnCharRule =
  | { readonly kind: 'priced'; readonly measure: (message: AIMessage) => number }
  | { readonly kind: 'excluded'; readonly reason: string }

/**
 * Every field of a message, priced or excluded, with a reason on every exclusion.
 *
 * Keyed on `keyof AIMessage`, so a field added to the interface is a compile error here
 * until somebody decides whether it is priced. The decision is a discriminated entry
 * the fold consumes, so an entry nobody reads is not a state this can be in.
 */
export const TURN_CHAR_RULES: Record<keyof AIMessage, TurnCharRule> = {
  content: { kind: 'priced', measure: (message) => message.content.length },
  /**
   * The omitted term, and the whole of location `tool_loop.ts:286`. A re-sent assistant
   * turn carries its tool calls, the vendor serializes every one of them into the
   * prompt, and the loop charged for the text beside them and not for them.
   *
   * `name` and `arguments` and not `id`: the id is a short server-authored correlation
   * token, and counting it would be counting our own bookkeeping as the model's output.
   */
  toolCalls: {
    kind: 'priced',
    measure: (message) =>
      (message.toolCalls ?? []).reduce(
        (total, call) => total + call.name.length + call.arguments.length,
        0
      ),
  },
  parts: {
    kind: 'excluded',
    reason: 'INVARIANT I14: content is the textual projection of parts',
  },
  role: {
    kind: 'excluded',
    reason:
      'a fixed label from a four-member union, not content. It is serialized to the ' +
      'vendor and costs a handful of tokens per turn, which the per-request fee and ' +
      'the worst-case reservation already absorb; pricing it would mean this ruler ' +
      'disagreed with every other character count in the package, all of which measure ' +
      'the text a caller wrote',
  },
  toolCallId: {
    kind: 'excluded',
    reason:
      'a server-authored correlation id, the same value already counted inside the ' +
      'assistant turn it answers. Pricing it here would charge one identifier twice, ' +
      'which is the mirror of the omission this table repairs',
  },
}

/**
 * What re-sending this turn costs, in characters.
 *
 * HONEST LIMIT, and it is the invariant's own: this measures CHARACTERS as an estimate
 * of tokens. Totality over the message's fields does not make it exact against a
 * vendor tokenizer, and nothing in this package can.
 */
export function appendedTurnChars(message: AIMessage): number {
  let total = 0
  for (const field of Object.keys(TURN_CHAR_RULES) as (keyof AIMessage)[]) {
    const rule = TURN_CHAR_RULES[field]
    if (rule.kind === 'priced') total += rule.measure(message)
  }
  return total
}
