import {
  DEFAULT_AI_MAX_TOOL_ROUNDS,
  DEFAULT_MAX_TOOL_ARGS_CHARS,
  DEFAULT_MAX_TOOLS_PER_ROUND,
  DEFAULT_MAX_TOOL_RESULT_CHARS,
  MAX_AI_TOOL_ROUNDS,
  MAX_TOOLS_PER_ROUND,
  MAX_TOOL_ARGS_CHARS,
  MAX_TOOL_RESULT_CHARS,
} from './constants.js'
import type { AIToolDefinition } from './ai_provider_contract.js'

/**
 * The four tool ceilings, resolved once each, and the one derivation over them.
 *
 * ## WHY THEY LIVE IN `config/` AND NOT BESIDE THE LOOP THAT ENFORCES THEM
 *
 * They were in `tools/tool_loop.ts` and `tools/tool_input.ts`, which is where they are
 * read, and C2 (D2-I2)'s boot relation needed two of them in
 * `config/validate_config.ts`. `AI_MODULE_GRAPH` declares no `config -> tools` edge, so
 * the choice was to declare one or to move the code, and this package has answered that
 * question the same way twice already: moving is the way out and declaring the edge is
 * the bad one. These are pure functions over config values with no dependency past
 * `constants.ts`, so `config` is where they belonged anyway; the loop is their first
 * reader, not their subject.
 *
 * The alternative was a second clamp inside the validator, and these functions exist
 * precisely to stop that: a raised ceiling that reaches the prompt without reaching the
 * reservation under-reserves exactly the requests that grow, which is the sentence
 * `resolveMaxToolResultChars` has carried since it was written.
 */

/** Resolve a ceiling: default when unset/malformed, clamped to the hard cap. */
function resolveCeiling(value: number | undefined, fallback: number, ceiling: number): number {
  const v = value ?? fallback
  if (!Number.isInteger(v) || v < 1) return Math.min(fallback, ceiling)
  return Math.min(v, ceiling)
}

/**
 * The effective max-rounds ceiling: the config value clamped to the hard cap.
 * Exported so the controller sizes the aggregate quota reservation
 * (`perRound x maxRounds`) with the EXACT clamp the loop enforces internally,
 * keeping the reservation and the loop's own round ceiling from ever drifting.
 */
export function resolveMaxRounds(value: number | undefined): number {
  return resolveCeiling(value, DEFAULT_AI_MAX_TOOL_ROUNDS, MAX_AI_TOOL_ROUNDS)
}

/**
 * The per-result truncation ceiling, resolved once for everyone who needs it.
 *
 * Two callers, and they have to agree: the executor truncates a tool's answer to it,
 * and the cost gate reserves for a round that carries the most a round may carry. Two
 * clamps of the same config field would let a raised ceiling reach the prompt without
 * reaching the reservation, which under-reserves precisely the requests that grow.
 */
export function resolveMaxToolResultChars(value: number | undefined): number {
  return resolveCeiling(value, DEFAULT_MAX_TOOL_RESULT_CHARS, MAX_TOOL_RESULT_CHARS)
}

/** Max tools executed in one round, resolved. The other half of a round's prompt growth. */
export function resolveMaxToolsPerRound(value: number | undefined): number {
  return resolveCeiling(value, DEFAULT_MAX_TOOLS_PER_ROUND, MAX_TOOLS_PER_ROUND)
}

/**
 * The per-call argument ceiling, resolved once for everyone who needs it.
 *
 * TWO CALLERS AND THEY HAVE TO AGREE, for the same reason the one above states.
 * `validateToolInput` refuses a call whose arguments cross it, and the chat
 * controller's cost reservation has to hold enough for a round that carries the most a
 * round may carry, now that C2 prices a re-sent turn's tool calls.
 */
export function resolveMaxToolArgsChars(value: number | undefined): number {
  return resolveCeiling(value, DEFAULT_MAX_TOOL_ARGS_CHARS, MAX_TOOL_ARGS_CHARS)
}

/**
 * The most one round may leave for the next, in characters.
 *
 * C2's HELD side, and it reads the same ceilings the settle's ruler charges against.
 * The carry used to be `maxToolsPerRound x maxToolResultChars`, the tool RESULTS a round
 * collects, and it omitted the tool CALLS the round re-sends, matching a settle that
 * measured `content` only. With `appendedTurnChars` charging `name + arguments` the hold
 * has to cover them or the settle runs past it and CLAMPS, which is the excess stopping
 * being recorded rather than being refused: the budget then reads healthy while real
 * spend goes by. The billing spec's equality case is what caught it, at 111,544 micros
 * against a hold of 111,400.
 *
 * The name term is the LONGEST advertised tool rather than an average, because the worst
 * case is a round of calls to the longest-named tool. With no tools advertised the caller
 * does not build the loop at all, so the zero is unreachable and is written rather than
 * guarded against.
 */
export function roundCarryChars(options: {
  readonly tools: readonly AIToolDefinition[]
  readonly maxToolsPerRound?: number | undefined
  readonly maxToolResultChars?: number | undefined
  readonly maxToolArgsChars?: number | undefined
}): number {
  const perRound = resolveMaxToolsPerRound(options.maxToolsPerRound)
  const longestName = options.tools.reduce(
    (longest, tool) => Math.max(longest, tool.name.length),
    0
  )
  return (
    perRound * resolveMaxToolResultChars(options.maxToolResultChars) +
    perRound * (longestName + resolveMaxToolArgsChars(options.maxToolArgsChars))
  )
}
