/**
 * The minimal JSON-Schema subset checker, shared by everything in this package
 * that has to believe a value a model wrote.
 *
 * It began life inside `tool_input.ts`, validating the arguments of a tool call,
 * and it is the same problem on the way out: an extraction is a forced tool call
 * whose arguments are the answer, so the value that comes back needs exactly the
 * checks the value that went in needed. Generalising it rather than writing a
 * second one is not tidiness. Two validators drift, and the day they disagree is
 * the day one of them lets through what the other refuses, with nobody able to
 * say which was right.
 *
 * Zero runtime dependency, on purpose: no ajv, no zod, no vine. A host with an
 * opinion supplies its own validator through the seam its call site publishes
 * (`parseInput` for a tool, `parseOutput` for an extraction), which is where a
 * schema this subset cannot express belongs.
 *
 * The subset is fail-closed twice over. An unsupported keyword throws rather
 * than being ignored, so a schema this checker cannot fully enforce is never
 * quietly half-enforced; and the value is REBUILT from the schema's declared
 * properties rather than filtered, which structurally drops `__proto__`,
 * `constructor`, `prototype` and every undeclared key instead of hunting for
 * them.
 *
 * ## Exactness, and why a total travels as a string
 *
 * `JSON.parse('{"total":1234.10}')` produces a binary float, and the cent it
 * loses is not a formatting detail: it is a reconciliation that does not
 * balance. The parse happens before any validator can look, so no amount of
 * checking afterwards recovers it. The only place to fix it is the schema: a
 * field with numeric consequence is declared `type: 'string'` and marked
 * `x-exact`, the model writes `"1234.10"`, and the digits reach the host
 * untouched.
 *
 * So `x-exact` on a non-string field is a schema fault, not a value fault, and
 * it throws wherever it is found. This package does no domain arithmetic and is
 * not going to; what it does is decline to destroy precision on the way
 * through, which is the one thing only it can do.
 */
import { isExactNumeral as solIsExactNumeral } from '@adonisjs-lasagna/sol/sdk'
import { MAX_AI_EXACT_NUMERAL_DIGITS } from '../config/constants.js'
import { nextDepth, WALK_ROOT, WalkTooDeepError, type WalkDepth } from './walk_depth.js'

/**
 * Why a value (or the schema describing it) was refused. Callers map this to
 * their own code: a tool call is `tool_input_invalid` whatever the kind, while
 * an extraction distinguishes a shape mismatch from a lost cent, because an
 * operator chasing "the model writes numbers where the schema says string" is
 * chasing something a re-prompt or a schema fix ends, and a plain mismatch is
 * not that.
 */
export type SchemaCheckErrorKind =
  /** The value does not match a schema this checker can enforce. */
  | 'shape'
  /** The schema itself is unusable (unsupported keyword, contradictory exactness). */
  | 'schema'
  /** An exact field arrived as a JSON number, or as a string that is not a numeral. */
  | 'exactness'

/**
 * A validation failure, carrying a message that names the field or the keyword
 * and NEVER echoes the value. The message is safe to log and safe to return.
 */
export class SchemaCheckError extends Error {
  readonly kind: SchemaCheckErrorKind

  constructor(message: string, kind: SchemaCheckErrorKind = 'shape') {
    super(message)
    this.kind = kind
  }
}

/** The keyword that marks a field as carrying numeric consequence. See the module docblock. */
export const EXACT_KEYWORD = 'x-exact'

/**
 * The keyword that marks a field as naming something that has to exist, carrying the
 * host's own word for what kind of thing it names. Beside `x-exact` because these two
 * are the whole set of keywords this package adds to JSON Schema, and a reader looking
 * for "what is ours" should find both in one place.
 *
 * Like `x-exact` it is stripped from the wire schema, so no provider is ever asked to
 * understand it, and it is listed below so the validator does not refuse a schema for
 * carrying it.
 */
export const REF_KEYWORD = 'x-ref'

/**
 * The keys a prototype-pollution payload arrives under.
 *
 * EXPORTED since D4-I8, which needed exactly this set and would otherwise have retyped it.
 * `admitHostParsedArgs` REFUSES a return carrying one of these where `deepSanitize` STRIPS
 * it, and the difference is the invariant: one is a door and the other is a repair. Two
 * copies of the list is the shape this bundle is named after, so there is one.
 */
export const DANGEROUS_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'constructor',
  'prototype',
])

const SUPPORTED_KEYWORDS = new Set([
  'type',
  'properties',
  'required',
  'enum',
  'maxLength',
  'minLength',
  'minimum',
  'maximum',
  'items',
  EXACT_KEYWORD,
  REF_KEYWORD,
])

// Pure annotations that constrain nothing; safe to ignore. `additionalProperties`
// is ignorable because the reconstruction already drops every undeclared key.
const IGNORED_KEYWORDS = new Set([
  'description',
  'title',
  'default',
  'examples',
  '$schema',
  '$id',
  'additionalProperties',
])

/**
 * Whether `text` is a numeral this package will hand to a host as an exact value.
 *
 * THE GRAMMAR IS THE KERNEL'S NOW, AND THIS IS THE WRAPPER EGR-05 ASKS FOR. The regular expression
 * and the digit walk lived here, in a module this package does not publish, so a second consumer
 * could not import them and the only move available to one was a second copy of the same characters:
 * two grammars for one thing, one character apart, on the path where money enters. `15-egress.md`'s
 * EGR-05 moves them to `/sdk` with the digit bound as an ARGUMENT, because the ceiling belongs to
 * the surface that is exposed and forty is this package's number rather than a property of decimal
 * notation.
 *
 * What this signature keeps is the one argument and the boolean, and the bound travels unchanged,
 * so no value this package accepted yesterday is refused today.
 *
 * **THE NAME DID NOT SURVIVE, AND A GATE IS WHY.** This read `isExactNumeral` when EGR-05 wrapped
 * it, on the argument that keeping the name kept every call site unchanged, which is a migration
 * argument wearing a design argument's clothes. `scripts/check-satellite-contract-debt.mjs` went
 * red: sol's `/sdk` golden now declares `isExactNumeral`, this package declared a second one, and
 * `contract-debt.json` had no row. The ledger's own history is the precedent for which way to
 * resolve that, because `quotas` has already been here: a row is admitted only WHILE the kernel
 * does not own the name, and when the kernel arrives the row and the local declaration go together.
 * The kernel owns it now. So the wrapper is renamed rather than declared, which also ends a real
 * ambiguity: `isExactNumeral` meant "under whatever ceiling you pass" in sol and "under this
 * package's forty" here, and two readings of one name in one workspace is the fold this design is
 * built against, arriving in a function name instead of a type.
 */
export function isAiExactNumeral(text: string): boolean {
  return solIsExactNumeral(text, { maxDigits: MAX_AI_EXACT_NUMERAL_DIGITS })
}

/**
 * Validate `value` against `schema` and hand back a prototype-safe rebuild of it.
 *
 * Named options rather than positionals: this is the reusable half, and a
 * signature that cannot grow a parameter without breaking every caller is the
 * thing the seam rule exists to prevent. Throws {@link SchemaCheckError}.
 */
export function validateAgainstSchema(options: {
  readonly schema: unknown
  readonly value: unknown
  /** What to call the value in a message, e.g. `arguments` or `output`. */
  readonly path: string
}): unknown {
  return walk(options.schema, options.value, options.path, WALK_ROOT)
}

/**
 * Recursively reconstruct `value` against `schema`, copying only declared, safe
 * keys and validating the supported subset. Fail-closed: an unsupported schema
 * keyword (`$ref`, `allOf`, `pattern`, `format`, ...) throws, so a schema this
 * checker cannot fully enforce is never silently passed.
 */
function walk(schema: unknown, value: unknown, path: string, depth: WalkDepth): unknown {
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
    throw new SchemaCheckError(`${path} has an invalid schema`, 'schema')
  }
  const node = schema as Record<string, unknown>
  for (const key of Object.keys(node)) {
    if (!SUPPORTED_KEYWORDS.has(key) && !IGNORED_KEYWORDS.has(key)) {
      throw new SchemaCheckError(
        `${path} uses an unsupported schema keyword: ${key.slice(0, 40)}`,
        'schema'
      )
    }
  }

  // Before anything is measured against this node: a mark on a field that cannot
  // carry one is a fault in the schema, whatever the value happens to be.
  assertExactSchema(node, path)

  if (Array.isArray(node.enum)) {
    if (!node.enum.some((option) => option === value)) {
      throw new SchemaCheckError(`${path} must be one of the allowed values`)
    }
  }

  const type = node.type
  switch (type) {
    case 'object':
      return walkObject(node, value, path, depth)
    case 'array':
      return walkArray(node, value, path, depth)
    case 'string':
      if (typeof value !== 'string') {
        // An exact field is the one case where the wrong type gets its own kind
        // AND its own sentence: a number here means the cent is already gone,
        // which is a different conversation with an operator than a field of the
        // wrong shape, and the message is what they read first.
        if (isExactNode(node) && typeof value === 'number') {
          throw new SchemaCheckError(
            `${path} is marked ${EXACT_KEYWORD} and arrived as a JSON number, so its precision ` +
              `was already lost in the parse; an exact field must be written as a string`,
            'exactness'
          )
        }
        throw new SchemaCheckError(`${path} must be a string`)
      }
      if (typeof node.maxLength === 'number' && value.length > node.maxLength) {
        throw new SchemaCheckError(`${path} exceeds its maxLength`)
      }
      if (typeof node.minLength === 'number' && value.length < node.minLength) {
        throw new SchemaCheckError(`${path} is shorter than its minLength`)
      }
      checkExactValue(node, value, path)
      return value
    case 'integer':
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        throw new SchemaCheckError(`${path} must be an integer`)
      }
      checkRange(node, value, path)
      return value
    case 'number':
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new SchemaCheckError(`${path} must be a number`)
      }
      checkRange(node, value, path)
      return value
    case 'boolean':
      if (typeof value !== 'boolean') throw new SchemaCheckError(`${path} must be a boolean`)
      return value
    case undefined:
      // A CONSTRAINT WITH NO TYPE IS A SCHEMA FAULT, and it is thrown here rather
      // than only refused at boot because `walk` is shared with the tool seam, which
      // is never boot-compiled. Each of these five keywords is enforced inside a
      // `case` above it, so on an untyped node every one of them was read by nothing:
      // a host declaring `{ maxLength: 200 }` and no type got a field this checker
      // silently did not bound, while believing it had said something.
      assertNoUnreachableConstraint(node, path)
      // No declared type: accept the value once enum (if any) has passed, but if it
      // is an object OR array still rebuild it prototype-safely, dropping any
      // __proto__ / constructor / prototype own key at every level, exactly like the
      // host-validator branch, so an untyped field is never a smuggled pollution gadget.
      if (Array.isArray(value)) return deepSanitize(value, depth, path)
      if (typeof value === 'object' && value !== null) {
        // AN UNTYPED NODE WITH NO `properties` SANITIZES RATHER THAN WALKS, which is
        // the array arm's rule applied to the shape beside it. `walkObject` keeps
        // only declared properties, so with none declared it answers `{}`: an
        // untyped node is a host declining to constrain the field, and emptying the
        // value is not what declining means. A TYPED object with no properties is
        // left alone on purpose, because there the emptying is the documented
        // doctrine and a host said `type: 'object'` to get it.
        if (Object.keys(childProperties(node)).length === 0) {
          return deepSanitize(value, depth, path)
        }
        return walkObject(node, value, path, depth)
      }
      return value
    default:
      throw new SchemaCheckError(`${path} declares an unsupported type`, 'schema')
  }
}

function walkObject(
  node: Record<string, unknown>,
  value: unknown,
  path: string,
  depth: WalkDepth
): unknown {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new SchemaCheckError(`${path} must be an object`)
  }
  const source = value as Record<string, unknown>
  const properties = childProperties(node)
  const required = Array.isArray(node.required) ? node.required : []

  const next = descend(depth, path)
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(properties)) {
    if (DANGEROUS_KEYS.has(key)) continue // never reconstruct a polluting key
    if (!Object.hasOwn(source, key)) continue
    out[key] = walk(properties[key], source[key], `${path}.${key}`, next)
  }
  for (const req of required) {
    // `Object.hasOwn`, not `in`: a required property whose name collides with an
    // Object.prototype member (e.g. "toString") must not read as present via the
    // prototype chain when the model actually omitted it.
    if (typeof req === 'string' && !Object.hasOwn(out, req)) {
      throw new SchemaCheckError(`${path} is missing the required property ${req.slice(0, 40)}`)
    }
  }
  return out
}

function walkArray(
  node: Record<string, unknown>,
  value: unknown,
  path: string,
  depth: WalkDepth
): unknown {
  if (!Array.isArray(value)) throw new SchemaCheckError(`${path} must be an array`)
  const itemsSchema = node.items
  // No `items` schema to validate elements against: still rebuild each element
  // prototype-safely rather than shallow-copy the raw parsed objects, so an element
  // object's __proto__ / constructor / prototype own key is dropped at every level
  // (a bare `[...value]` would leave them intact and hand them to the caller).
  // The SECOND of the two `.map(deepSanitize)` sites the brand refuses. Both are
  // written out with their depth now, and this one is the arm that made the first
  // design's single mutant insufficient: a value nested through single-element
  // arrays reaches here at every level.
  if (itemsSchema === undefined) {
    const next = descend(depth, path)
    return value.map((item, i) => deepSanitize(item, next, `${path}[${i}]`))
  }
  const next = descend(depth, path)
  return value.map((item, i) => walk(itemsSchema, item, `${path}[${i}]`, next))
}

function checkRange(node: Record<string, unknown>, value: number, path: string): void {
  if (typeof node.minimum === 'number' && value < node.minimum) {
    throw new SchemaCheckError(`${path} is below its minimum`)
  }
  if (typeof node.maximum === 'number' && value > node.maximum) {
    throw new SchemaCheckError(`${path} is above its maximum`)
  }
}

/**
 * Keywords this checker enforces ONLY inside a declared type's arm.
 *
 * Five, and the list is exactly that short on a measurement rather than by
 * caution. `maxLength` and `minLength` are read in `case 'string'`, `minimum` and
 * `maximum` in `checkRange` from the two number arms, and `items` in `walkArray`.
 * On an untyped node every one of them is read by nobody, so a host wrote a bound
 * and got a field this checker silently does not bound.
 *
 * `enum`, `properties` and `required` are deliberately ABSENT, and the first
 * design of this rule had all three: `enum` is checked BEFORE the type switch and
 * `properties` and `required` are honoured for an untyped node through
 * `walkObject`, so all three already work without a type. Refusing them would
 * have turned three working declarations into boot failures, which is why the null
 * mutant for this invariant is that all three still boot.
 */
export const TYPE_ONLY_KEYWORDS = ['maxLength', 'minLength', 'minimum', 'maximum', 'items'] as const

/**
 * Refuse a constraint that nothing will ever read.
 *
 * Thrown from `walk` rather than only refused at boot, and the difference is the
 * tool seam: `validateAgainstSchema` is shared with `tool_input.ts`, whose schemas
 * are never boot-compiled, so a boot-only rule would have left that whole path
 * exactly as it was. The first design claimed the boot check covered the tool path
 * for free, and it does not.
 */
function assertNoUnreachableConstraint(node: Record<string, unknown>, path: string): void {
  const declared = TYPE_ONLY_KEYWORDS.filter((keyword) => node[keyword] !== undefined)
  if (declared.length === 0) return
  throw new SchemaCheckError(
    `${path} declares ${declared.join(', ')} with no \`type\`, and this checker reads ` +
      `${declared.length === 1 ? 'that keyword' : 'those keywords'} only inside a declared ` +
      `type, so the constraint would be enforced by nothing. Declare the type the keyword ` +
      `belongs to, or remove the keyword`,
    'schema'
  )
}

/** Whether this node claims numeric consequence. */
function isExactNode(node: Record<string, unknown>): boolean {
  return node[EXACT_KEYWORD] === true
}

/**
 * `x-exact` anywhere other than on a string is a contradiction: the mark exists
 * to keep a value out of `JSON.parse`'s float, and every other type either goes
 * through it or has no digits to lose. It throws where it is written rather than
 * being ignored, because ignoring it would leave a schema author believing the
 * cents are protected.
 */
function assertExactSchema(node: Record<string, unknown>, path: string): void {
  const mark = node[EXACT_KEYWORD]
  if (mark === undefined) return
  if (typeof mark !== 'boolean') {
    throw new SchemaCheckError(
      `${path} declares ${EXACT_KEYWORD} as something other than a boolean`,
      'schema'
    )
  }
  if (mark && node.type !== 'string') {
    throw new SchemaCheckError(
      `${path} is marked ${EXACT_KEYWORD} but is not declared type: 'string'; a value with ` +
        `numeric consequence travels as a string, because JSON.parse rounds a number before ` +
        `any validator can look at it`,
      'schema'
    )
  }
}

/** The leaf rule for a declared-string node: a marked field must be a numeral. */
function checkExactValue(node: Record<string, unknown>, value: string, path: string): void {
  if (!isExactNode(node)) return
  if (!isAiExactNumeral(value)) {
    throw new SchemaCheckError(
      `${path} is marked ${EXACT_KEYWORD} and must be a plain decimal numeral of at most ` +
        `${MAX_AI_EXACT_NUMERAL_DIGITS} digits (no exponent, no separators, no leading zeros)`,
      'exactness'
    )
  }
}

/**
 * Walk schema and value together looking ONLY for exactness faults.
 *
 * This exists because a host `parseOutput` supersedes the subset checker, which
 * is what makes it an escape hatch worth having, and the exactness rule is the
 * one thing that must not be superseded. Not out of distrust: by the time a host
 * validator sees the value, `JSON.parse` has already turned `1234.10` into a
 * float and the cent is gone. No validator, ours or theirs, can get it back. So
 * the mark is checked against the RAW parsed value first, always, and the rest
 * of the schema is whoever's job the host chose.
 *
 * It descends only what it understands (`properties`, `items`) and says nothing
 * about anything else; a schema shape it cannot read is the validator's business,
 * not this walk's.
 */
export function auditExactness(options: {
  readonly schema: unknown
  readonly value: unknown
  readonly path: string
}): string[] {
  const problems: string[] = []
  auditNode(options.schema, options.value, options.path, problems, 0)
  return problems
}

function auditNode(
  schema: unknown,
  value: unknown,
  path: string,
  problems: string[],
  depth: number
): void {
  if (depth > MAX_AUDIT_DEPTH) return
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) return
  const node = schema as Record<string, unknown>

  if (isExactNode(node)) {
    if (typeof value === 'number') {
      problems.push(
        `${path} is marked ${EXACT_KEYWORD} and arrived as a JSON number, so its precision was ` +
          `already lost in the parse; an exact field must be written as a string`
      )
    } else if (typeof value === 'string' && !isAiExactNumeral(value)) {
      problems.push(
        `${path} is marked ${EXACT_KEYWORD} and is not a plain decimal numeral of at most ` +
          `${MAX_AI_EXACT_NUMERAL_DIGITS} digits`
      )
    }
    return
  }

  const properties = childProperties(node)
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    const source = value as Record<string, unknown>
    for (const key of Object.keys(properties)) {
      if (!Object.hasOwn(source, key)) continue
      auditNode(properties[key], source[key], `${path}.${key}`, problems, depth + 1)
    }
  }
  if (Array.isArray(value) && node.items !== undefined) {
    value.forEach((item, i) => auditNode(node.items, item, `${path}[${i}]`, problems, depth + 1))
  }
}

/**
 * A backstop on the exactness walk only. The validator's own recursion is bounded
 * by the schema, which is host-authored; this walk runs before it on a value that
 * is not, so it declines to follow a schema deeper than anything real.
 */
const MAX_AUDIT_DEPTH = 32

/** The `properties` map of a schema node, or an empty one. */
function childProperties(node: Record<string, unknown>): Record<string, unknown> {
  return typeof node.properties === 'object' && node.properties !== null
    ? (node.properties as Record<string, unknown>)
    : {}
}

/**
 * Recursively rebuild `value`, dropping `__proto__` / `constructor` / `prototype`
 * at every level. Used wherever a host validator runs instead of the subset
 * checker (there is no schema whitelist in that branch), so the host never sees a
 * pollution key even in a nested object.
 *
 * `depth` is REQUIRED and is a {@link WalkDepth}, which is the mechanism and not
 * ceremony. This walk had no bound at all, so a value nested past the engine's
 * stack arrived as an uncaught `RangeError` and left as an untyped 500, while the
 * bounded walk in this same file sat two functions above it. A plain
 * `depth: number` does not close it: the array arm below is a `.map` callback, and
 * `.map` passes the INDEX as the second argument, so the depth would have been
 * zero at every level of exactly the shape the bound is for. The brand turns that
 * line into `TS2345`.
 *
 * The refusal is a `SchemaCheckError` of kind `shape` rather than `schema`: the
 * declaration may be perfectly good and what arrived too deep is the value, so it
 * is the model's to fix and is re-askable, which is the split X3 landed.
 */
export function deepSanitize(value: unknown, depth: WalkDepth, path = 'value'): unknown {
  if (Array.isArray(value)) {
    // Written as an arrow and not as `value.map(deepSanitize)`, which is the line
    // this brand exists to refuse. `nextDepth` is called ONCE for the level rather
    // than per element, because every element of an array sits at the same depth
    // and calling it inside the callback would charge a thousand-element array a
    // thousand levels.
    const next = descend(depth, path)
    return value.map((item, i) => deepSanitize(item, next, `${path}[${i}]`))
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>
    const next = descend(depth, path)
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(source)) {
      if (DANGEROUS_KEYS.has(key)) continue
      out[key] = deepSanitize(source[key], next, `${path}.${key}`)
    }
    return out
  }
  return value
}

/**
 * Freeze a rebuilt value, and everything under it, in place.
 *
 * IT LIVED IN THE EXTRACT CONTROLLER AND THAT IS WHY ITS DOCBLOCK WAS FALSE. It
 * opened by saying the walk is "bounded by construction: the object came out of
 * `validateAgainstSchema`, so its depth is capped by the compiled schema's depth",
 * which is true of one of the two paths that reach it: a host `parseOutput`
 * SUPERSEDES the subset checker, and what comes back is the host's shape with no
 * schema over it. A recursion two thousand lines away from the walk that actually
 * bounds it is a recursion nobody checks that claim against, which is the same
 * complaint this invariant makes about `MAX_AUDIT_DEPTH` sitting two functions from
 * an unbounded walk. So it sits here, beside the walk it depends on, exported so a
 * spec can reach its refusal directly rather than only through a controller.
 *
 * Its depth shares `deepSanitize`'s counter and bound, which is what makes the
 * bound sound rather than decorative: every value that reaches here through either
 * path has already been rebuilt under the same ceiling from the same root, so this
 * walk cannot refuse an answer the validator accepted. Said plainly, because the
 * difference matters to whoever reads the next failure: through today's two callers
 * the refusal below is a BACKSTOP and not a reachable control. It is carried anyway
 * because the signature is the thing that stops the third caller handing over a
 * value nothing has bounded, which is exactly how this walk came to be unbounded in
 * the first place.
 */
export function deepFreeze(value: unknown, depth: WalkDepth, path = 'answer'): void {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return
  Object.freeze(value)
  const next = descend(depth, path)
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    deepFreeze(child, next, `${path}.${key}`)
  }
}

/**
 * One level down, with the mint's refusal translated into this file's vocabulary.
 *
 * The mint raises its own error class so that `walk_depth.ts` imports nothing from
 * here; this is the one place that turns it into a `SchemaCheckError`, so every
 * caller of the walks above keeps catching exactly what it already caught.
 */
function descend(depth: WalkDepth, path: string): WalkDepth {
  try {
    return nextDepth(depth, path)
  } catch (error) {
    if (error instanceof WalkTooDeepError) throw new SchemaCheckError(error.message)
    throw error
  }
}
