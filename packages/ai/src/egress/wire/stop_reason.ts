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
import type { AiReservedSseEvent } from '../../config/constants.js'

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
export const STOP_EVENT = 'stop' satisfies AiReservedSseEvent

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
 * - `tool_calls_empty`: it said it was calling a tool and then called none. W8 of
 *   `05-egress.md` is why this is a value: the vendor word for that is the same word it
 *   sends for a round that DID call a tool, which classifies as `normal`, so a round that
 *   finalized zero calls ended identically to a clean answer. The audit row said `completed`,
 *   the tool loop had nothing to run, and the client got an empty turn with no event anywhere
 *   saying so. "Nothing was looked at" was spelled exactly like "nothing was wrong".
 *
 * A BREAKING MOVEMENT OF A PUBLISHED TYPE, taken as one by the user’s decision of 2026-11-20.
 * This union is exported and reaches hosts through `StreamFragment.stopReason`, so a host
 * switching exhaustively on it stops compiling. The tempting additive dodge, giving the union
 * the `(string & {})` tail nine other published unions carry, would dissolve the compile gates
 * at {@link STOP_FATALITY} and at `ABORT_REASON_BY_STOP` into index signatures, which is the
 * foundation's second trap and the opposite of what this invariant is for.
 */
export type AiStopDisposition =
  | 'normal'
  | 'truncated'
  | 'paused'
  | 'refused'
  | 'unknown'
  | 'tool_calls_empty'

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

/**
 * The words each dialect sends when the model says it is calling a tool.
 *
 * A total `Record` over the dialects, so a third dialect is a compile error here rather than a
 * parser whose empty-call round goes back to looking clean. The words are the vendors’ and not
 * ours, which is why they are kept per dialect like the tables above: `function_call` is the
 * pre-tools spelling an older or self-hosted OpenAI-compatible server still sends, and it means
 * the same thing.
 */
const TOOL_CALL_STOP_REASONS: Record<AiWireDialect, ReadonlySet<string>> = {
  anthropic: new Set(['tool_use']),
  openai: new Set(['tool_calls', 'function_call']),
}

/**
 * Which words ARE dispositions, as a total `Record` over the union, which is C3 (D2-I5)'s half
 * of this file.
 *
 * ## THE DEFECT: A TRUSTED DECLARATION USED AS A KEY
 *
 * `StreamFragment.stopReason` is typed `AiStopDisposition`, and a HOST provider supplies it: a
 * contract implementation this package does not see can put any string there and the compiler
 * believes the annotation. The spine then used that value to index `ABORT_REASON_BY_STOP`, an
 * object literal, so a word outside the union answered `undefined` and the frame read as a clean
 * end -- and `'constructor'` answered with a FUNCTION. Ten lines from that index,
 * `classifyStopReason` already takes the hostile-key posture with a `Map`, for exactly this
 * reason, on wire text from the same providers.
 *
 * ## A `Record` AND NOT AN `as const` ARRAY, which diverges from the analysis
 *
 * C3 asks for a new `AI_STOP_DISPOSITIONS` array with `AiStopDisposition` derived from it. That
 * publishes a second name for a vocabulary the union already is, and `AiStopDisposition` is
 * exported from two entries, so the type's printed form moves in both goldens to buy a name
 * nothing else needs.
 *
 * A total `Record` keyed on the union holds the drift in BOTH directions with no new surface: a
 * member added to the union is a compile error here, and a key that is not a member is a compile
 * error too. The array form holds only the second, because `Exclude`-style checks cannot hold the
 * first without an unused type alias. It is also the device this file already uses twice, at
 * `STOP_FATALITY` and `TOOL_CALL_STOP_REASONS`.
 */
const STOP_DISPOSITION_MEMBERS: Record<AiStopDisposition, true> = {
  normal: true,
  truncated: true,
  paused: true,
  refused: true,
  unknown: true,
  tool_calls_empty: true,
}

const STOP_DISPOSITIONS: ReadonlySet<string> = new Set(Object.keys(STOP_DISPOSITION_MEMBERS))

/**
 * Whether a host-supplied word is a disposition this package knows.
 *
 * A `ReadonlySet` and not an `in` test or an object lookup, which is the whole point: the two
 * vocabularies above it take the same posture and say so, because `'constructor'` and
 * `'__proto__'` answer on an object literal and answer with values that are not dispositions.
 */
export function isStopDisposition(raw: unknown): raw is AiStopDisposition {
  return typeof raw === 'string' && STOP_DISPOSITIONS.has(raw)
}

/** Classify one dialect's stop reason. Total: anything unlisted is `'unknown'`. */
export function classifyStopReason(dialect: AiWireDialect, raw: string): AiStopDisposition {
  const table = dialect === 'anthropic' ? ANTHROPIC_STOP_REASONS : OPENAI_FINISH_REASONS
  return table.get(raw) ?? 'unknown'
}

/** What a disposition does to the request, as opposed to what it says about the answer. */
export type AiStopFatality = 'clean' | 'recorded' | 'fatal'

/**
 * Every disposition classified, total over the union.
 *
 * IT WAS A BOOLEAN `||` AND THAT FORCED NOTHING. `disposition === 'refused' ||`
 * `disposition === 'unknown'` compiles clean for a union that has grown a member, and
 * classifies the new one as non-fatal by DEFAULT, which is the silent absorption this invariant
 * exists to stop and which the fix itself would have planted: W8’s fix-order row says to land
 * this table BEFORE adding `tool_calls_empty` for exactly that reason, and that is the order
 * taken.
 *
 * - `clean`: the model finished, including finishing in order to call a tool.
 * - `recorded`: handed to the caller with the reason attached, because for a chat the bytes
 *   that did arrive are still the answer the tenant paid for and only the caller knows whether
 *   a partial answer is usable.
 * - `fatal`: the request ends. A refusal and a word this package has never seen are both
 *   fatal, because neither is an answer.
 *
 * `tool_calls_empty` is RECORDED and not fatal, which is W8’s stated fail posture on both
 * surfaces. The chat-versus-extraction split an earlier design proposed is not expressible:
 * `isFatalStop` has exactly one consumer, the shared spine, and there is no surface parameter,
 * so rather than invent one the split is dropped, because extraction's own zero-field refusal
 * already covers the case it was invented for.
 */
export const STOP_FATALITY: Record<AiStopDisposition, AiStopFatality> = {
  normal: 'clean',
  truncated: 'recorded',
  paused: 'recorded',
  refused: 'fatal',
  unknown: 'fatal',
  tool_calls_empty: 'recorded',
}

/**
 * Whether this disposition ends the request rather than the answer.
 *
 * One reader of {@link STOP_FATALITY} rather than a condition of its own, so the question "is
 * this fatal" has one answer and a disposition added to the union cannot be answered by
 * omission.
 */
export function isFatalStop(disposition: AiStopDisposition): boolean {
  return STOP_FATALITY[disposition] === 'fatal'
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
  modelVersion: string | undefined,
  /**
   * How many tool calls this round actually finalized.
   *
   * REQUIRED, which is the whole of W8’s mechanism on this arm: the decision lives once, here,
   * and neither dialect can drift from it, because neither parser compiles without handing the
   * number over. A default would have put the decision back in two places and made the one
   * that forgot look correct.
   */
  finalizedToolCalls: number
): StreamFragment | undefined {
  if (raw === undefined) return undefined
  const disposition = classifyStopReason(dialect, raw)
  if (disposition === 'normal') {
    // THE ROUND THAT SAID IT WAS CALLING A TOOL AND CALLED NONE. The vendor sends the same
    // word either way, so this is the only place the two can be told apart: the count is what
    // the parser finalized, and zero means the model announced a call and then produced no
    // usable one, which the id-less fragment at `openai_sse.ts` quietly drops.
    if (!TOOL_CALL_STOP_REASONS[dialect].has(raw) || finalizedToolCalls > 0) return undefined
    return {
      data: sanitizeStopReason(raw),
      tokens: 0,
      event: STOP_EVENT,
      stopReason: 'tool_calls_empty',
      ...(modelVersion === undefined ? {} : { modelVersion }),
    }
  }
  return {
    data: sanitizeStopReason(raw),
    tokens: 0,
    event: STOP_EVENT,
    stopReason: disposition,
    ...(modelVersion === undefined ? {} : { modelVersion }),
  }
}
