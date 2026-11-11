import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { DEFAULT_MAX_TOOL_ARGS_CHARS, MAX_TOOL_ARGS_CHARS } from '../config/constants.js'
import {
  deepSanitize,
  SchemaCheckError,
  validateAgainstSchema,
} from '../extraction/schema_check.js'

/**
 * Validate and safely reconstruct a model-generated tool-call argument string
 * with ZERO runtime dependency (no ajv / zod / vine in the
 * package). Model output is untrusted input, so the pipeline is fail-closed:
 *
 * 1. **Bound before parse**: reject an `arguments` string longer than
 *    `maxArgsChars` BEFORE `JSON.parse`, so an adversarial mega-payload never
 *    reaches the parser.
 * 2. **Parse**: a parse error is a rejection (the model emitted malformed JSON).
 * 3. **Prototype-safe reconstruction**: never spread the parsed object. Rebuild a
 *    fresh object copying ONLY the keys the tool's `inputSchema.properties`
 *    declares (the manifest whitelist idiom), which structurally drops
 *    `__proto__` / `constructor` / `prototype` and any undeclared key, so a
 *    pollution payload cannot reach `Object.prototype` or the handler.
 * 4. **Schema check**: either the host's own `parseInput` (e.g. a vine schema, the
 *    app's dependency, never the satellite's) OR the shipped minimal JSON-Schema
 *    subset checker validates the reconstructed value.
 *
 * Steps 3 and 4 live in {@link validateAgainstSchema}, shared with the output
 * side: an extraction is a forced tool call whose arguments are the answer, so
 * the same value gets the same checks in both directions rather than through two
 * validators that would eventually disagree.
 *
 * On any failure it emits `guard.ai_tool_input_invalid` and throws
 * `AIException('tool_input_invalid')`, with a message that names the field or
 * keyword and NEVER echoes the attacker-supplied value. Every kind of schema
 * failure maps to the one code here: for a tool call, a lost cent and a wrong
 * shape are both simply arguments this call is not going to run with.
 */
export function validateToolInput(
  rawArgs: string,
  tool: {
    name: string
    inputSchema: Readonly<Record<string, unknown>>
    parseInput?: (raw: unknown) => unknown
  },
  opts: { maxArgsChars?: number; tenantId?: string } = {}
): Record<string, unknown> {
  const maxArgsChars = clamp(opts.maxArgsChars, DEFAULT_MAX_TOOL_ARGS_CHARS, MAX_TOOL_ARGS_CHARS)
  try {
    if (typeof rawArgs !== 'string') throw new SchemaCheckError('arguments must be a JSON string')
    // Empty argument text is a common "no-arg" tool call; treat it as `{}`.
    const text = rawArgs.length === 0 ? '{}' : rawArgs
    if (text.length > maxArgsChars) {
      throw new SchemaCheckError(`arguments exceed the ${maxArgsChars}-character bound`)
    }

    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      throw new SchemaCheckError('arguments are not valid JSON')
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new SchemaCheckError('arguments must be a JSON object')
    }

    // A host `parseInput` validator supersedes the shipped subset checker: hand it
    // the parsed args with dangerous keys recursively stripped (prototype-safe, no
    // schema whitelist so the host sees the real arguments), and sanitize whatever
    // it returns. The subset checker does NOT also run in this branch.
    if (tool.parseInput) {
      const safeParsed = deepSanitize(parsed) as Record<string, unknown>
      let validated: unknown
      try {
        validated = tool.parseInput(safeParsed)
      } catch (error) {
        throw new SchemaCheckError(
          error instanceof Error && error.message.length > 0
            ? `parseInput rejected the arguments: ${first120(error.message)}`
            : 'parseInput rejected the arguments'
        )
      }
      if (validated === undefined || validated === null) return safeParsed
      if (typeof validated !== 'object' || Array.isArray(validated)) {
        throw new SchemaCheckError('parseInput must return an object')
      }
      // Deep, not shallow: a host validator could return a nested object, and its
      // whole return is re-injected into the handler, so drop any dangerous key at
      // EVERY level (symmetric with the deepSanitize applied to its input).
      return deepSanitize(validated) as Record<string, unknown>
    }

    // No host validator: prototype-safe whitelist reconstruction (copies only the
    // keys declared in inputSchema.properties, dropping every undeclared and every
    // dangerous key) plus the minimal JSON-Schema-subset check.
    return validateAgainstSchema({
      schema: tool.inputSchema,
      value: parsed,
      path: 'arguments',
    }) as Record<string, unknown>
  } catch (error) {
    const message =
      error instanceof SchemaCheckError ? error.message : 'the tool arguments are invalid'
    emitAiGuardEvent('guard.ai_tool_input_invalid', {
      ...(opts.tenantId !== undefined ? { tenantId: opts.tenantId } : {}),
      metadata: { tool: tool.name.slice(0, 64) },
    })
    throw new AIException('tool_input_invalid', `Refusing the tool call: ${message}`)
  }
}

function first120(message: string): string {
  return message.length > 120 ? message.slice(0, 120) : message
}

function clamp(value: number | undefined, fallback: number, ceiling: number): number {
  const v = value ?? fallback
  if (!Number.isInteger(v) || v < 1) return Math.min(fallback, ceiling)
  return Math.min(v, ceiling)
}
