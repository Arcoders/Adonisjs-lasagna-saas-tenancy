import AIException from '../runtime/ai_exception.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { DEFAULT_MAX_TOOL_ARGS_CHARS, MAX_TOOL_ARGS_CHARS } from '../config/constants.js'
import { WALK_ROOT } from '../extraction/walk_depth.js'
import {
  DANGEROUS_KEYS,
  deepSanitize,
  SchemaCheckError,
  validateAgainstSchema,
} from '../extraction/schema_check.js'

/**
 * Why a host `parseInput` return was refused. Closed, so a reason without a message does not
 * compile and a reason nobody wrote cannot be served a generic one.
 */
export const HOST_PARSE_REJECTIONS = [
  'not_an_object',
  'an_array',
  'a_thenable',
  'an_exotic_object',
  'a_dangerous_key',
] as const

export type HostParseRejection = (typeof HOST_PARSE_REJECTIONS)[number]

/**
 * One message per reason, naming the shape and NEVER echoing the value, which is the promise
 * `SchemaCheckError` carries and the reason these messages are safe to log and to return.
 */
const HOST_PARSE_MESSAGES: Record<HostParseRejection, string> = {
  not_an_object: 'parseInput must return an object',
  an_array: 'parseInput must return an object and not an array',
  a_thenable:
    'parseInput must be synchronous: it returned a promise, and awaiting a host validator ' +
    'here would run the handler against arguments nothing has validated',
  an_exotic_object:
    'parseInput must return plain JSON data: it returned an object with a prototype of its ' +
    'own (a Date, a Map, a class instance), which cannot be written down faithfully',
  a_dangerous_key:
    'parseInput returned an object carrying a prototype-polluting key, which is refused ' +
    'rather than stripped',
}

/** A plain object: `{}`, `Object.create(null)`, or `JSON.parse` output. Nothing else. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null) return false
  const proto = Object.getPrototypeOf(value) as unknown
  return proto === Object.prototype || proto === null
}

/** A promise, or anything a host hand-rolled that would be awaited by mistake. */
function isThenable(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

/** Refuse, as the typed error every failure in this module already routes through. */
function refuseHostParse(reason: HostParseRejection): never {
  throw new SchemaCheckError(HOST_PARSE_MESSAGES[reason])
}

/** Walk every value a host returned, refusing the first shape that cannot be admitted. */
function admitDeep(value: unknown): void {
  if (isThenable(value)) refuseHostParse('a_thenable')
  if (Array.isArray(value)) {
    for (const item of value) admitDeep(item)
    return
  }
  if (typeof value === 'object' && value !== null) {
    if (!isPlainObject(value)) refuseHostParse('an_exotic_object')
    for (const key of Object.keys(value)) {
      if (DANGEROUS_KEYS.has(key)) refuseHostParse('a_dangerous_key')
      admitDeep((value as Record<string, unknown>)[key])
    }
  }
}

/**
 * The ONE door a host `parseInput` return passes through. Admits the value unchanged or throws.
 *
 * IT THROWS RATHER THAN ANSWERING A UNION, and that is the whole shape of the repair. A door
 * answering `{ ok } | { bad }` gives the object-truthiness footgun a call site to appear at,
 * which is the widening this bundle is named after; a door that throws has none, and every
 * rejection routes through the guard event and the refusal `validateToolInput` already owns.
 *
 * IT ADMITS OR REFUSES AND NEVER REPAIRS, which is the invariant's own title and the reason
 * `deepSanitize` is gone from this path. What shipped here instead was a repair wearing a
 * check's clothes, and both halves were REPRODUCED BY RUNNING rather than read:
 *
 *   - An async `parseInput` returns a `Promise`, which is an object and is not an array, so it
 *     passed the shipped `typeof !== 'object' || isArray` test. `deepSanitize` of a promise
 *     has no own enumerable keys, so it answered `{}` and THE HANDLER RAN WITH NO ARGUMENTS,
 *     silently, with no spec noticing. The type half closes it for a host that typechecks,
 *     `parseInput` now returning `Record<string, unknown> | undefined`, and this arm closes it
 *     for a host that does not.
 *   - A `Date` at any depth flattened to `{}`, so the handler saw an empty object where the
 *     host had put a date. Refusing at the door is what lets `canonicalizeToolArgs` stay as it
 *     is: repairing the hash downstream would change the hash domain and invalidate every
 *     in-flight confirmation token for no gain, which is what the fix order says.
 *
 * WHAT THE THENABLE ARM IS ACTUALLY WORTH, measured by removing it. For a REAL promise it
 * decides only the reason word: `isPlainObject` refuses `Promise.prototype` anyway, so the call
 * is refused either way and what changes is whether the host reads "must be synchronous" or
 * "must return plain JSON data". For a HAND-ROLLED thenable it is load-bearing, because
 * `{ then: fn }` is a plain object and nothing else here would stop it. Both arms were planted
 * and watched, and the asymmetry is stated because the cheap reading, that this arm is what
 * catches async validators, is half wrong.
 *
 * ONE LENIENCY IS KEPT AND DECLARED. `undefined` means "no opinion, use the sanitized input",
 * which is what the narrowed type says, and `null` is treated the same way because that is
 * today's behaviour and no finding names it. A typed host cannot write `null`; an untyped one
 * that does gets the input rather than a refusal, and that conflation is the one thing on this
 * path still answering a value for an absence.
 */
export function admitHostParsedArgs(value: unknown): Record<string, unknown> {
  if (isThenable(value)) {
    // THE HALF REFUSING ALONE DOES NOT CLOSE. Finding 208 names two effects, "silently yields
    // `{}` arguments" AND "an unhandled rejection", and the second survives a refusal: by the
    // time this runs the host's promise exists, and nothing is attached to it, so a validator
    // that rejects takes the process down through `unhandledRejection` on a deployment that
    // treats it as fatal. Attaching a no-op rejection handler is the whole of the remedy; it
    // cannot change the refusal, which has already been decided.
    void (value as PromiseLike<unknown>).then(
      () => {},
      () => {}
    )
    refuseHostParse('a_thenable')
  }
  if (Array.isArray(value)) refuseHostParse('an_array')
  if (!isPlainObject(value)) refuseHostParse('not_an_object')
  admitDeep(value)
  return value
}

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
    parseInput?: (raw: unknown) => Record<string, unknown> | undefined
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
      const safeParsed = deepSanitize(parsed, WALK_ROOT) as Record<string, unknown>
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
      // ONE DOOR, and it admits or refuses rather than repairing. What stood here was
      // `deepSanitize(validated)`, which answered `{}` for an async validator's promise and
      // flattened a `Date` to `{}` at any depth, both silently. See
      // {@link admitHostParsedArgs}.
      return admitHostParsedArgs(validated)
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
      metadata: { tool: tool.name.slice(0, AI_GUARD_METADATA_MAX_CHARS) },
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
