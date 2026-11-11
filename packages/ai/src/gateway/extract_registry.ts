/**
 * Which extraction a request is asking for, resolved from the host's declarations.
 *
 * A request names a schema; it never carries one. So the request path's whole job
 * here is a lookup, and the only reason this module exists rather than an inline
 * `schemas[name]` is that the answer has to be COMPILED, and compiling walks the
 * declaration. Doing that per request would charge every caller for a walk over a
 * document shape that has not changed since boot.
 *
 * The memo is keyed on the config object itself and held weakly. A host's config is
 * one object for the life of the process, so the memo hits from the second request
 * onward and disappears with the config it describes; a spec that builds a fresh
 * config per test gets a fresh compile and no cross-test bleed, which is the reason
 * to key on the object rather than on a module-level name.
 *
 * Boot has already compiled every declaration once (`assertExtractSchemas`), so a
 * throw from here means a declaration mutated after boot. That is treated as what it
 * is: an unknown schema, refused with the same 400 as a name nobody declared, rather
 * than a 500 that reads like the extraction machinery broke.
 */
import type { AIExtractConfig } from '../config/define_config.js'
import AIException from '../runtime/ai_exception.js'
import { compileExtractSchema, type CompiledExtractSchema } from './extract_schema.js'

/** Compiled declarations, per config object. */
const MEMO = new WeakMap<AIExtractConfig, Map<string, CompiledExtractSchema>>()

/**
 * The compiled schema a request named.
 *
 * Refuses with `invalid_request` when the name is not one this deployment declares,
 * and says which names it does. Listing them is deliberate: the set is host
 * vocabulary, identical for every tenant, and already visible to anyone who can call
 * the route, so naming them turns a guessing game into a working integration.
 */
export function resolveExtractSchema(
  extract: AIExtractConfig | undefined,
  name: unknown
): CompiledExtractSchema {
  const declared = extract?.schemas
  if (declared === undefined || Object.keys(declared).length === 0) {
    throw new AIException(
      'invalid_request',
      'this deployment declares no extraction schemas (config.ai.extract.schemas)'
    )
  }
  if (typeof name !== 'string' || name.length === 0) {
    throw new AIException(
      'invalid_request',
      `schema must be one of: ${Object.keys(declared).sort().join(', ')}`
    )
  }

  let compiled = MEMO.get(extract!)
  if (!compiled) {
    compiled = new Map()
    MEMO.set(extract!, compiled)
  }
  const hit = compiled.get(name)
  if (hit) return hit

  // `Object.hasOwn`, not a truthiness check on the lookup: a request naming
  // `constructor` or `toString` would otherwise reach a function off the prototype
  // and hand it to a compiler that expects a declaration.
  if (!Object.hasOwn(declared, name)) {
    throw new AIException(
      'invalid_request',
      `no extraction schema named "${name}"; this deployment declares: ` +
        Object.keys(declared).sort().join(', ')
    )
  }

  let result: CompiledExtractSchema
  try {
    result = compileExtractSchema(declared[name]!)
  } catch {
    throw new AIException(
      'invalid_request',
      `the extraction schema named "${name}" is not usable; boot compiles every declared ` +
        `schema, so this means it changed after start-up`
    )
  }
  compiled.set(name, result)
  return result
}

/** Whether this deployment offers any extraction at all. Read by the route mount. */
export function hasExtractSchemas(extract: AIExtractConfig | undefined): boolean {
  return Object.keys(extract?.schemas ?? {}).length > 0
}
