/**
 * Validating what the model wrote, which until now happened nowhere.
 *
 * The output rail this package already had is bytes and regular expressions: a
 * total bound and a set of decidable detectors looking for things that must not
 * leave. Nothing anywhere checked that a structured answer is the SHAPE the
 * caller asked for, because until an extraction existed, no answer had a shape;
 * chat answers prose and prose has none.
 *
 * An extraction does, so this is the missing half, and it is deliberately built
 * out of pieces that already existed rather than a new mechanism: the schema
 * subset the tool seam validates arguments with, the deadline every host
 * callback runs under, and the guard rail every refusal reports through.
 *
 * ## Three ways an answer is not an answer, and one that is not the answer's fault
 *
 * A model can fail to call the forced tool at all, it can call it with a value
 * that does not match the schema, and it can write a number where a field with
 * numeric consequence was declared a string. Those are three different
 * conversations with an operator, so they carry three codes rather than one:
 * the first is usually a prompt or a model that cannot do forced calls, the
 * second is a schema the model cannot satisfy, and the third is a cent about to
 * go missing. All three are re-askable, and all three are refusals once the
 * configured re-asks are spent. A fourth outcome is not the model's at all: the
 * host's own `parseOutput` timing out is an operator's rail not answering, and
 * folding that into "the model wrote garbage" would send somebody debugging a
 * model that was working.
 *
 * ## Why the re-ask is bounded and configurable rather than fixed
 *
 * Every re-ask is a whole priced call. One is the default because the second
 * attempt is where nearly all of the value is, and a host that knows its
 * documents can raise it to the ceiling. What never happens is an unbounded
 * loop, and what never comes back is a half-built object: an answer is complete
 * and valid, or it is a typed refusal.
 */
import type { AIErrorCode } from '../runtime/ai_exception.js'
import type { AIExtractConfig } from '../config/define_config.js'
import type { OutputParser } from '../config/output_parser.js'
import {
  DEFAULT_AI_EXTRACT_REPAIR_ATTEMPTS,
  DEFAULT_AI_MAX_EXTRACT_CHARS,
  DEFAULT_AI_OUTPUT_PARSE_TIMEOUT_MS,
  MAX_AI_EXTRACT_REPAIR_ATTEMPTS,
  MAX_AI_MAX_EXTRACT_CHARS,
  MAX_AI_OUTPUT_PARSE_TIMEOUT_MS,
} from '../config/constants.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type { CompiledExtractSchema } from './extract_schema.js'
import { composeDeadlineSignal, raceDeadline } from '../runtime/host_deadline.js'
import {
  auditExactness,
  deepSanitize,
  SchemaCheckError,
  validateAgainstSchema,
} from './schema_check.js'

/** The resolved, clamped extraction bounds. See {@link resolveExtractSettings}. */
export interface ExtractSettings {
  /** Bound on the raw answer text, applied BEFORE `JSON.parse`. */
  readonly maxOutputChars: number
  /** Re-asks allowed on top of the first attempt. */
  readonly maxRepairAttempts: number
  /** Deadline for the host's `parseOutput`, in ms. */
  readonly parseTimeoutMs: number
  /** The host validator, when it configured one. Absent means the shipped subset checker. */
  readonly parser: OutputParser | undefined
}

/**
 * Fold `config.ai.extract` into resolved bounds.
 *
 * Every bound is clamped toward strictness. Boot validation refuses an
 * out-of-range value first; this is what holds if it ever does not, and both
 * layers clamp the same direction.
 */
export function resolveExtractSettings(extract: AIExtractConfig | undefined): ExtractSettings {
  return {
    maxOutputChars: clamp(
      extract?.maxOutputChars,
      DEFAULT_AI_MAX_EXTRACT_CHARS,
      MAX_AI_MAX_EXTRACT_CHARS
    ),
    maxRepairAttempts: clampFromZero(
      extract?.maxRepairAttempts,
      DEFAULT_AI_EXTRACT_REPAIR_ATTEMPTS,
      MAX_AI_EXTRACT_REPAIR_ATTEMPTS
    ),
    parseTimeoutMs: clamp(
      extract?.parseTimeoutMs,
      DEFAULT_AI_OUTPUT_PARSE_TIMEOUT_MS,
      MAX_AI_OUTPUT_PARSE_TIMEOUT_MS
    ),
    parser: extract?.parseOutput,
  }
}

/**
 * Why an answer was not accepted. Published OPEN at the edge (§5D) through the
 * error codes; inside the package it is closed and total, so a reason added
 * later is a compile error here rather than a silent default.
 */
export type StructuredOutputRejection = 'no_tool_call' | 'schema_invalid' | 'exactness_violated'

/** The code each rejection surfaces as. Total by construction. */
const CODE_BY_REJECTION: Record<StructuredOutputRejection, AIErrorCode> = {
  no_tool_call: 'output_tool_call_missing',
  schema_invalid: 'output_schema_invalid',
  exactness_violated: 'output_exactness_violated',
}

/**
 * What one call to the model produced, as the caller reports it to the loop.
 *
 * Two kinds, and there is deliberately no third for "the model declined". A
 * refusal is not a bad answer to ask again for: re-asking buys the same refusal
 * at full price, so the caller THROWS `output_stop_unexpected` (422, fatal)
 * rather than reporting it here. The distinction is worth stating because
 * `no_tool_call` is the tempting place to file it, and filing it there would
 * spend every configured re-ask on a model that already said no.
 */
export type StructuredOutputAttempt =
  /** The forced tool came back; `raw` is its argument text, unparsed. */
  | { readonly kind: 'arguments'; readonly raw: string }
  /** The model answered without calling the tool it was told to call. */
  | { readonly kind: 'no_tool_call'; readonly detail: string }

/** What one validation produced. A union, so a caller cannot read a value off a refusal. */
export type StructuredOutputValidation =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | {
      readonly ok: false
      readonly rejection: Exclude<StructuredOutputRejection, 'no_tool_call'>
      readonly problems: readonly string[]
    }
  /** Not a verdict on the answer: the host's own validator never answered. */
  | { readonly ok: false; readonly rejection: 'unavailable'; readonly detail: string }

/** What the caller is handed to compose the re-ask with. */
export interface RepairInstruction {
  /** 1-based index of the attempt that failed. */
  readonly attempt: number
  readonly rejection: StructuredOutputRejection
  /** Field-level reasons, each naming a path and never echoing a value. */
  readonly problems: readonly string[]
  /** A ready-made turn for the model, bounded so a re-ask cannot inflate the prompt. */
  readonly instruction: string
}

/** The end of the whole exchange. `ok: false` carries the code the caller answers with. */
export type StructuredOutputResult =
  | {
      readonly ok: true
      readonly value: Record<string, unknown>
      /** How many calls it took, including the first. */
      readonly attempts: number
    }
  | {
      readonly ok: false
      readonly code: AIErrorCode
      readonly rejection: StructuredOutputRejection | 'unavailable'
      readonly detail: string
      readonly attempts: number
    }

/** Problems quoted back to the model. Past a handful the answer is wrong, not nearly right. */
const MAX_REPAIR_PROBLEMS = 5
/** Bound on the re-ask turn. It is prompt, and prompt is charged. */
const MAX_REPAIR_INSTRUCTION_CHARS = 800
/** Bound on a host validator's message before it is quoted into a problem. */
const MAX_PARSER_MESSAGE_CHARS = 120

/**
 * Validate one answer, and say which of the three ways it failed.
 *
 * Order matters and is not negotiable:
 *
 * 1. **Bound, then parse.** An answer past the bound is refused before
 *    `JSON.parse` sees it, the same rule the tool-input side follows.
 * 2. **Rebuild prototype-safely.** `__proto__`, `constructor` and `prototype`
 *    are dropped at every level before anything else looks at the value,
 *    including the host's validator.
 * 3. **Exactness, always.** Checked here, against the raw parsed value, because
 *    a host `parseOutput` supersedes the subset checker and this is the one rule
 *    that must not be superseded: by the time any validator runs, a number has
 *    already been through `JSON.parse` and the cent is gone.
 * 4. **Then the schema**, by the host's validator if it has one, by the shipped
 *    subset checker if it does not.
 */
export async function validateStructuredOutput(options: {
  readonly schema: CompiledExtractSchema
  readonly raw: string
  readonly settings: ExtractSettings
  readonly signal: AbortSignal
  readonly tenantId?: string | undefined
}): Promise<StructuredOutputValidation> {
  const { schema, raw, settings, signal, tenantId } = options

  const text = typeof raw === 'string' && raw.length > 0 ? raw : '{}'
  if (text.length > settings.maxOutputChars) {
    return invalid(schema, tenantId, [
      `the answer is longer than the ${settings.maxOutputChars}-character bound`,
    ])
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return invalid(schema, tenantId, ['the answer is not valid JSON'])
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return invalid(schema, tenantId, ['the answer must be a JSON object'])
  }
  const safe = deepSanitize(parsed) as Record<string, unknown>

  const exactness = auditExactness({ schema: schema.schema, value: safe, path: schema.name })
  if (exactness.length > 0) {
    emitRejection(schema, tenantId, 'exactness_violated')
    return { ok: false, rejection: 'exactness_violated', problems: exactness }
  }

  if (settings.parser !== undefined) {
    return runHostParser(settings.parser, safe, options)
  }

  try {
    const value = validateAgainstSchema({
      schema: schema.schema,
      value: safe,
      path: schema.name,
    }) as Record<string, unknown>
    return { ok: true, value }
  } catch (error) {
    if (error instanceof SchemaCheckError && error.kind === 'exactness') {
      emitRejection(schema, tenantId, 'exactness_violated')
      return { ok: false, rejection: 'exactness_violated', problems: [error.message] }
    }
    return invalid(schema, tenantId, [
      error instanceof SchemaCheckError ? error.message : 'the answer does not match the schema',
    ])
  }
}

/**
 * Run the host's validator on a leash, and believe only what it returns cleanly.
 *
 * A throw is how a parser refuses, so it is a re-askable rejection carrying the
 * parser's own message. A deadline is not a verdict: it says the rail is not
 * answering, which is an operator's problem and not the model's, so it stops the
 * exchange instead of spending another call on it.
 */
async function runHostParser(
  parser: OutputParser,
  safe: Record<string, unknown>,
  options: {
    readonly schema: CompiledExtractSchema
    readonly settings: ExtractSettings
    readonly signal: AbortSignal
    readonly tenantId?: string | undefined
  }
): Promise<StructuredOutputValidation> {
  const { schema, settings, signal, tenantId } = options
  const { signal: deadline, dispose } = composeDeadlineSignal(signal, settings.parseTimeoutMs)
  try {
    const returned: unknown = await raceDeadline(
      async () => parser.parse({ value: safe, schemaName: schema.name, signal: deadline }),
      deadline,
      'output parser'
    )
    if (returned === undefined || returned === null) return { ok: true, value: safe }
    if (typeof returned !== 'object' || Array.isArray(returned)) {
      return invalid(schema, tenantId, ['parseOutput must return an object'])
    }
    // Deep, not shallow: a host validator may build a nested object, and the
    // whole return becomes the answer, so drop any dangerous key at EVERY level
    // (symmetric with the sanitize applied on the way in).
    return { ok: true, value: deepSanitize(returned) as Record<string, unknown> }
  } catch (error) {
    if (signal.aborted || deadline.aborted) {
      return {
        ok: false,
        rejection: 'unavailable',
        detail: signal.aborted
          ? 'the request was aborted while the answer was being validated'
          : `parseOutput did not answer within ${settings.parseTimeoutMs}ms`,
      }
    }
    const message = error instanceof Error ? error.message : ''
    return invalid(schema, tenantId, [
      message.length > 0
        ? `parseOutput rejected the answer: ${message.slice(0, MAX_PARSER_MESSAGE_CHARS)}`
        : 'parseOutput rejected the answer',
    ])
  } finally {
    dispose()
  }
}

/**
 * Ask, validate, and ask again a bounded number of times.
 *
 * The model call is the caller's: it passes `call`, which does whatever that
 * operation does (assemble the turn, force the tool, drain the stream) and
 * reports back only what happened. That keeps this loop pure enough to test
 * against every failure ordering without a provider, and keeps the decision that
 * matters — how many times we are willing to pay — in one readable place.
 *
 * A client that hangs up stops the loop rather than buying a re-ask nobody will
 * read.
 */
export async function extractWithRepair(options: {
  readonly schema: CompiledExtractSchema
  readonly settings: ExtractSettings
  readonly signal: AbortSignal
  readonly tenantId?: string | undefined
  readonly call: (input: {
    readonly attempt: number
    readonly repair: RepairInstruction | null
  }) => Promise<StructuredOutputAttempt>
}): Promise<StructuredOutputResult> {
  const { schema, settings, signal, tenantId, call } = options
  const total = 1 + settings.maxRepairAttempts

  let repair: RepairInstruction | null = null
  let attempts = 0

  for (let attempt = 1; attempt <= total; attempt++) {
    if (attempt > 1 && signal.aborted) break
    attempts = attempt

    const produced = await call({ attempt, repair })
    if (produced.kind === 'no_tool_call') {
      emitRejection(schema, tenantId, 'no_tool_call', attempt)
      repair = composeRepair(schema, attempt, 'no_tool_call', [produced.detail])
      continue
    }

    const outcome = await validateStructuredOutput({
      schema,
      raw: produced.raw,
      settings,
      signal,
      tenantId,
    })
    if (outcome.ok) return { ok: true, value: outcome.value, attempts: attempt }
    if (outcome.rejection === 'unavailable') {
      return {
        ok: false,
        code: 'output_parse_unavailable',
        rejection: 'unavailable',
        detail: outcome.detail,
        attempts: attempt,
      }
    }
    repair = composeRepair(schema, attempt, outcome.rejection, outcome.problems)
  }

  // Nothing was ever asked (a zero-attempt configuration cannot happen: the total
  // is one plus a non-negative bound), so `repair` always describes the last failure.
  const last = repair
  const rejection = last?.rejection ?? 'schema_invalid'
  return {
    ok: false,
    code: CODE_BY_REJECTION[rejection],
    rejection,
    detail: describeExhaustion(schema, rejection, attempts, last?.problems ?? []),
    attempts,
  }
}

/** The re-ask turn: what was wrong, and the one rule a model gets wrong most. */
function composeRepair(
  schema: CompiledExtractSchema,
  attempt: number,
  rejection: StructuredOutputRejection,
  problems: readonly string[]
): RepairInstruction {
  const quoted = problems.slice(0, MAX_REPAIR_PROBLEMS).join('; ')
  const exactness =
    schema.exactFields.length > 0
      ? ` These fields must be written as strings, digits and decimal point only, never as ` +
        `numbers: ${schema.exactFields.join(', ')}.`
      : ''
  const head =
    rejection === 'no_tool_call'
      ? `The previous answer did not call the ${schema.name} tool`
      : `The previous answer was not accepted`
  const instruction =
    `${head}: ${quoted}. Answer again by calling the ${schema.name} tool with every field ` +
    `exactly as its schema declares it.${exactness}`
  return {
    attempt,
    rejection,
    problems,
    instruction: instruction.slice(0, MAX_REPAIR_INSTRUCTION_CHARS),
  }
}

function describeExhaustion(
  schema: CompiledExtractSchema,
  rejection: StructuredOutputRejection,
  attempts: number,
  problems: readonly string[]
): string {
  const tail = problems.slice(0, MAX_REPAIR_PROBLEMS).join('; ')
  if (rejection === 'no_tool_call') {
    return `the model did not call the ${schema.name} tool in ${attempts} attempt(s): ${tail}`
  }
  if (rejection === 'exactness_violated') {
    return (
      `the model wrote a number where ${schema.name} declares an exact field, in ${attempts} ` +
      `attempt(s): ${tail}`
    )
  }
  return `the answer did not match ${schema.name} in ${attempts} attempt(s): ${tail}`
}

function invalid(
  schema: CompiledExtractSchema,
  tenantId: string | undefined,
  problems: readonly string[]
): StructuredOutputValidation {
  emitRejection(schema, tenantId, 'schema_invalid')
  return { ok: false, rejection: 'schema_invalid', problems }
}

/**
 * Report the trip. The metadata is the schema name, the reason and the attempt
 * number: all three are ours or the host's, and none of them is content. The
 * field paths stay out even though they are schema-declared, because a schema
 * key can be as telling as a value once it is in a dashboard.
 */
function emitRejection(
  schema: CompiledExtractSchema,
  tenantId: string | undefined,
  rejection: StructuredOutputRejection,
  attempt = 1
): void {
  emitAiGuardEvent('guard.ai_output_schema_invalid', {
    ...(tenantId !== undefined ? { tenantId } : {}),
    metadata: { schema: schema.name.slice(0, AI_GUARD_METADATA_MAX_CHARS), rejection, attempt },
  })
}

/** A positive bound: absent or nonsense takes the default, and everything clamps down. */
function clamp(value: number | undefined, fallback: number, ceiling: number): number {
  const v = value ?? fallback
  if (!Number.isInteger(v) || v < 1) return Math.min(fallback, ceiling)
  return Math.min(v, ceiling)
}

/** The same, for a bound whose zero is meaningful: zero re-asks is a real choice. */
function clampFromZero(value: number | undefined, fallback: number, ceiling: number): number {
  const v = value ?? fallback
  if (!Number.isInteger(v) || v < 0) return Math.min(fallback, ceiling)
  return Math.min(v, ceiling)
}
