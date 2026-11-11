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
  /** The full ordered content. Mutually exclusive with `content`. */
  readonly parts?: readonly AIContentPart[]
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
 */
export function messageImageParts(message: AIMessage): readonly AIImagePart[] {
  if (message.parts === undefined) return []
  return message.parts.filter(isImagePart)
}

/** Every image part across a whole request, in message order then part order. */
export function requestImageParts(messages: readonly AIMessage[]): readonly AIImagePart[] {
  const images: AIImagePart[] = []
  for (const message of messages) images.push(...messageImageParts(message))
  return images
}
