import AIException from '../../runtime/ai_exception.js'
import { MAX_TOOL_ARGS_CHARS } from '../../config/constants.js'
import type { AIToolCall, StreamFragment } from '../../config/ai_provider_contract.js'
import { parseSseFrames } from './sse_frames.js'
import { sanitizeModelVersion, stopFragment } from './stop_reason.js'
import type { WireAccumulator } from '../../runtime/wire_accumulator.js'
import { budgetOf, type BudgetedByteSource, type WireMint } from './wire_budget.js'

/**
 * A streamed tool call accumulating across its delta chunks, keyed by `index`.
 *
 * `args` is a {@link WireAccumulator} for the reason the Anthropic twin gives: the
 * interface has no `+`, so `existing.args += entry.function.arguments` stops
 * compiling on the line the defect lived on, and the ceiling is a constructor
 * argument rather than a check somebody has to remember to write.
 */
interface ToolCallAccumulator {
  id: string
  name: string
  args: WireAccumulator
}

/**
 * Parse an OpenAI-compatible chat-completions SSE byte stream (DeepSeek, Kimi,
 * and any OpenAI-compatible endpoint) into StreamFragments. Text arrives on
 * `choices[].delta.content`; the final `usage.completion_tokens` (when the caller
 * requested usage) is emitted as a `usage` fragment. Streamed
 * `choices[].delta.tool_calls[]` are accumulated by `index` and
 * emitted as one `tool_call` fragment per call when `finish_reason` is
 * `'tool_calls'`; a call that never received an id and name is discarded rather
 * than surfaced partial. The `finish_reason` is read WHOLE rather than only
 * compared against `'tool_calls'`: this dialect has its own vocabulary
 * (`length`, `content_filter`) and anything that is not a clean end is reported
 * as one {@link stopFragment}, emitted last. The `data: [DONE]` sentinel ends the stream; an error
 * payload becomes a sanitized {@link AIException} (a classified code only, never
 * the upstream body); a malformed frame is skipped.
 */
export async function* parseOpenAiStream(
  source: BudgetedByteSource
): AsyncIterable<StreamFragment> {
  const budget = budgetOf(source)
  let reportedCompletionTokens = 0
  const toolCalls = new Map<number, ToolCallAccumulator>()
  // What the vendor said it actually ran. Stamped onto the fragments the parser
  // already yields rather than emitted as its own, so the fragment COUNT (and with
  // it the output bound and the SSE ids) is unchanged by recording it.
  let modelVersion: string | undefined
  // Held rather than yielded where it is read. This dialect sends its usage in a
  // chunk AFTER the one carrying `finish_reason`, and every token it meters is in
  // that frame, so a stop emitted in place would let a consumer stop before the
  // only number that says what the call cost. See {@link stopFragment}.
  let pendingStop: string | undefined
  // W8. How many calls this round actually finalized, which `stopFragment` REQUIRES. The
  // vendor sends `tool_calls` whether or not a usable call came with it, so this count is the
  // only thing that can tell a round that called a tool from one that announced a call and
  // produced nothing: the id-less fragment at the discard below is dropped on purpose, and a
  // round made entirely of those used to end exactly like a clean answer.
  let finalizedToolCalls = 0

  for await (const frame of parseSseFrames(source)) {
    if (frame.data === '[DONE]') break

    const payload = tryParse(frame.data)
    if (payload === undefined) continue // malformed frame: skip, never crash

    if (payload.error !== undefined) {
      throw toOpenAiException(payload.error)
    }

    modelVersion ??= readModelVersion(payload)
    const stamp = modelVersion === undefined ? {} : { modelVersion }

    const content = readContent(payload)
    if (content) yield { data: content, tokens: 0, ...stamp }

    accumulateToolCalls(toolCalls, payload, budget)
    const finishReason = readFinishReason(payload)
    if (finishReason === 'tool_calls') {
      for (const call of finalizeToolCalls(toolCalls)) {
        yield { data: '', tokens: 0, event: 'tool_call', toolCall: call, ...stamp }
        finalizedToolCalls += 1
      }
      toolCalls.clear() // consumed: never re-emit a call
    }

    const completion = readCompletionTokens(payload)
    if (completion !== undefined && completion > reportedCompletionTokens) {
      yield { data: '', tokens: completion - reportedCompletionTokens, event: 'usage', ...stamp }
      reportedCompletionTokens = completion
    }

    if (finishReason !== undefined) pendingStop = finishReason
  }

  // Last, after every usage frame this stream had to offer.
  const stop = stopFragment('openai', pendingStop, modelVersion, finalizedToolCalls)
  if (stop) yield stop
}

/** The resolved model an OpenAI-compatible chunk carries, if present and sane. */
function readModelVersion(payload: Record<string, unknown>): string | undefined {
  const model = payload.model
  return sanitizeModelVersion(typeof model === 'string' ? model : undefined)
}

function tryParse(data: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(data)
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

function readContent(payload: Record<string, unknown>): string | undefined {
  const choices = payload.choices as Array<{ delta?: { content?: unknown } }> | undefined
  const content = choices?.[0]?.delta?.content
  return typeof content === 'string' ? content : undefined
}

function readCompletionTokens(payload: Record<string, unknown>): number | undefined {
  const usage = payload.usage as { completion_tokens?: unknown } | null | undefined
  const tokens = usage?.completion_tokens
  return typeof tokens === 'number' && Number.isFinite(tokens) ? tokens : undefined
}

function readFinishReason(payload: Record<string, unknown>): string | undefined {
  const choices = payload.choices as Array<{ finish_reason?: unknown }> | undefined
  const reason = choices?.[0]?.finish_reason
  return typeof reason === 'string' ? reason : undefined
}

/** Accumulate this frame's `delta.tool_calls[]` deltas by `index`; id and name arrive once, arguments stream. */
function accumulateToolCalls(
  calls: Map<number, ToolCallAccumulator>,
  payload: Record<string, unknown>,
  budget: WireMint
): void {
  const choices = payload.choices as Array<{ delta?: { tool_calls?: unknown } }> | undefined
  const deltas = choices?.[0]?.delta?.tool_calls
  if (!Array.isArray(deltas)) return
  for (const raw of deltas) {
    // A null / non-object array element is a malformed delta: skip it rather than
    // dereference it (matching the "a malformed frame is skipped" contract and the
    // Anthropic parser's `?.` house style), so a hostile upstream cannot crash the pump.
    if (raw === null || typeof raw !== 'object') continue
    const entry = raw as {
      index?: unknown
      id?: unknown
      function?: { name?: unknown; arguments?: unknown }
    }
    if (typeof entry.index !== 'number' || !Number.isInteger(entry.index)) continue
    const existing =
      calls.get(entry.index) ??
      ({
        id: '',
        name: '',
        args: budget.accumulator(MAX_TOOL_ARGS_CHARS),
      } satisfies ToolCallAccumulator)
    if (typeof entry.id === 'string' && entry.id.length > 0) existing.id = entry.id
    if (typeof entry.function?.name === 'string' && entry.function.name.length > 0) {
      existing.name = entry.function.name
    }
    // Refuses rather than growing. See the Anthropic twin: the throw leaves the
    // generator and the socket is cancelled in `readProviderBody`'s `finally`.
    if (typeof entry.function?.arguments === 'string') {
      existing.args.append(entry.function.arguments)
    }
    calls.set(entry.index, existing)
  }
}

/** Fully-identified tool calls in index order, as {@link AIToolCall}s (arguments validated later). */
function finalizeToolCalls(calls: Map<number, ToolCallAccumulator>): AIToolCall[] {
  return [...calls.entries()]
    .filter(([, call]) => call.id.length > 0 && call.name.length > 0)
    .sort(([a], [b]) => a - b)
    .map(([, call]) => ({ id: call.id, name: call.name, arguments: call.args.value }))
}

/** Map an OpenAI-compatible error payload to a sanitized code, never echoing the body. */
function toOpenAiException(error: unknown): AIException {
  const detail = error as { code?: string; type?: string } | null
  const marker = detail?.code ?? detail?.type
  if (marker === 'rate_limit_exceeded' || marker === 'insufficient_quota') {
    return new AIException('rate_limited', 'provider rate limited')
  }
  return new AIException('provider_unavailable', 'provider stream error')
}
