/**
 * Why the model stopped, read off the wire and classified.
 *
 * Every dialect reports this and, until now, the package looked at exactly one
 * value of it (`tool_use`) and treated every other value as an ordinary end. A
 * model that declined to answer therefore travelled the same path as a short
 * reply and the audit row said `completed`, which is a trail that states
 * something untrue about what happened.
 *
 * The two vocabularies are kept as data, one table per dialect, because they are
 * the vendor's words and not ours: Anthropic says `end_turn` and `max_tokens`,
 * an OpenAI-compatible endpoint says `stop` and `length`, and flattening them
 * into one list would mean a reason that means "fine" in one dialect silently
 * meaning "fine" in a dialect that never sends it.
 *
 * A value in neither table is {@link AiStopDisposition} `'unknown'`, and unknown
 * is a REFUSAL rather than a normal end. That is the whole point of the module:
 * the day a vendor adds a reason, the request that meets it fails loudly with
 * the new word in the guard metadata, instead of being recorded as a clean
 * answer that a reader would have no way to question.
 */
import type { StreamFragment } from '../../config/ai_provider_contract.js'

/**
 * The reserved fragment event a parser uses to report why the model stopped:
 * `stopReason` carries the {@link AiStopDisposition}, `data` carries the
 * vendor's own word (sanitized), and `tokens` is 0.
 *
 * It is the one reserved event that never reaches a socket. The streaming spine
 * intercepts it, records it on the run and drops it, exactly as the tool loop
 * intercepts `tool_call`. That keeps the fragment COUNT, the SSE ids and the
 * client's event vocabulary byte-for-byte what they were, so learning why a
 * model stopped costs a client nothing: what the client sees instead is the
 * terminal frame it already reads, now carrying the truth rather than
 * `completed`.
 */
export const STOP_EVENT = 'stop'

/** A wire dialect that reports why generation stopped. */
export type AiWireDialect = 'anthropic' | 'openai'

/**
 * What a stop reason means for the answer:
 *
 * - `normal`: the model finished, including finishing in order to call a tool.
 * - `truncated`: it ran into the output cap. The prose is real but incomplete,
 *   which is exactly the case a caller extracting fields must not accept.
 * - `paused`: it stopped expecting to be resumed (a server-side tool turn). We
 *   do not resume, so what arrived is a fragment of an answer.
 * - `refused`: it declined, or a content filter stopped it.
 * - `unknown`: a word this package has never seen.
 */
export type AiStopDisposition = 'normal' | 'truncated' | 'paused' | 'refused' | 'unknown'

/**
 * The vocabularies, as `Map`s rather than object literals on purpose: the key
 * comes straight off a hostile wire, and a plain object would answer
 * `'constructor'` with a function that is not a disposition. The parsers already
 * take that posture everywhere else (a malformed frame is skipped, never
 * dereferenced), and this is the same posture at the one place where wire text
 * is used as a lookup key.
 */
const ANTHROPIC_STOP_REASONS: ReadonlyMap<string, AiStopDisposition> = new Map([
  ['end_turn', 'normal'],
  ['stop_sequence', 'normal'],
  ['tool_use', 'normal'],
  ['max_tokens', 'truncated'],
  ['pause_turn', 'paused'],
  ['refusal', 'refused'],
])

const OPENAI_FINISH_REASONS: ReadonlyMap<string, AiStopDisposition> = new Map([
  ['stop', 'normal'],
  ['tool_calls', 'normal'],
  // The pre-tools spelling. Still emitted by older and by self-hosted
  // OpenAI-compatible servers, and it means the same clean end.
  ['function_call', 'normal'],
  ['length', 'truncated'],
  ['content_filter', 'refused'],
])

/** Classify one dialect's stop reason. Total: anything unlisted is `'unknown'`. */
export function classifyStopReason(dialect: AiWireDialect, raw: string): AiStopDisposition {
  const table = dialect === 'anthropic' ? ANTHROPIC_STOP_REASONS : OPENAI_FINISH_REASONS
  return table.get(raw) ?? 'unknown'
}

/**
 * Whether this disposition ends the request rather than the answer. A refusal
 * and an unrecognized word are both fatal; a truncation and a pause are recorded
 * and handed to the caller, because for a chat the bytes that did arrive are
 * still the answer the tenant paid for, and only the caller knows whether a
 * partial answer is usable.
 */
export function isFatalStop(disposition: AiStopDisposition): boolean {
  return disposition === 'refused' || disposition === 'unknown'
}

/** How much of a vendor's word is kept for the operator who has to look it up. */
const MAX_RAW_STOP_REASON_CHARS = 64

/**
 * Reduce a wire stop reason to something safe to put in a guard's metadata and a
 * log line: lower-case letters, digits, `_` and `-`, bounded.
 *
 * The raw word is worth keeping precisely for the `unknown` case, since "a
 * reason we do not know" is useless to whoever has to add it and `pause_turn_v2`
 * is an afternoon's work. It is still upstream text, so it is bounded and
 * stripped before it goes anywhere, like every other value this package accepts
 * from a provider.
 */
export function sanitizeStopReason(raw: string): string {
  const kept = raw.toLowerCase().replace(/[^a-z0-9_-]/g, '')
  return kept.slice(0, MAX_RAW_STOP_REASON_CHARS)
}

const MAX_MODEL_VERSION_CHARS = 128

/**
 * The model a provider SAID it ran, or nothing when what it said is not a model
 * version.
 *
 * Out of bounds means dropped, never truncated, which is the same rule
 * {@link sanitizeStopReason}'s neighbours already follow for provider text: half
 * an identifier reads exactly like a whole one to whoever queries the column
 * later, so recording nothing is the only honest answer. The audit column is
 * nullable precisely so "the provider did not say" is expressible.
 *
 * This lives here, and is applied where a fragment is ADOPTED rather than once
 * per adapter, because the bound existed twice as a bare `128` inside the two
 * shipped SSE parsers and nowhere on the seam. Every provider those two do not
 * parse -- a host's own `AIProviderContract`, which this package documents and
 * the self-hosted wave exists to support -- reached the writer unbounded, and the
 * column is a `varchar(255)`. A gateway that reports its model as a full route
 * string would have made every request a 22001 on the audit insert, which is
 * fail-closed: a 503 handed back after the model had already been paid for.
 */
export function sanitizeModelVersion(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  return raw.length > 0 && raw.length <= MAX_MODEL_VERSION_CHARS ? raw : undefined
}

/**
 * Build the stop fragment for a reason, or nothing at all when the model ended
 * cleanly (or never said why, which is the only honest reading of silence).
 *
 * Both parsers hold their reason and call this LAST, after the round's final
 * `usage` fragment, and that ordering is money rather than tidiness. An
 * OpenAI-compatible endpoint sends its usage in a chunk AFTER the one carrying
 * `finish_reason`, and its text fragments carry `tokens: 0`, so every token that
 * dialect meters arrives in that one frame. A consumer that stopped at the stop
 * would settle an answer that ran to the full output cap at zero tokens.
 * Emitting the stop terminally means a consumer can stop dead on it and still
 * have been told what the call cost.
 */
export function stopFragment(
  dialect: AiWireDialect,
  raw: string | undefined,
  modelVersion: string | undefined
): StreamFragment | undefined {
  if (raw === undefined) return undefined
  const disposition = classifyStopReason(dialect, raw)
  if (disposition === 'normal') return undefined
  return {
    data: sanitizeStopReason(raw),
    tokens: 0,
    event: STOP_EVENT,
    stopReason: disposition,
    ...(modelVersion === undefined ? {} : { modelVersion }),
  }
}
