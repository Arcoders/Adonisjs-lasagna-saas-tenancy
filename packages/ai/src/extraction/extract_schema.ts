/**
 * An extraction schema, as the host declares it and as this package uses it.
 *
 * An extraction is a forced tool call whose arguments are the answer, so a
 * schema here is the same JSON Schema subset a tool declares, plus one mark:
 * `x-exact` on a field with numeric consequence. That mark is the whole reason
 * this module compiles rather than just carrying the object around.
 *
 * Compiling happens once, away from the request path, and answers three
 * questions the request path should never have to:
 *
 * 1. **Is the schema usable at all?** A root that is not an object, a field
 *    marked exact while declared a number, a nesting depth past what the
 *    validator will walk. Every one of those is a mistake in the declaration,
 *    and finding it when the host writes it is worth more than finding it after
 *    the model call has been paid for.
 * 2. **Which fields are exact?** The list rides along because more than one
 *    thing wants it: the re-ask names those fields when the model writes a
 *    number, and the audit trail records which of them were filled.
 * 3. **What goes on the wire?** `x-exact` is ours, not JSON Schema's, and a
 *    provider that validates tool schemas strictly will reject a keyword it does
 *    not know. So the compiled form carries a wire copy with every `x-`
 *    annotation removed, and the serializer sends that. Stripping at
 *    serialization time instead would mean remembering to, in each dialect,
 *    forever.
 *
 * What compiling deliberately does NOT do is reject a keyword the subset checker
 * cannot enforce. A host with a `parseOutput` is entitled to a schema the subset
 * cannot express; the checker refuses those at validation time, when it is known
 * whether a host validator is going to run instead.
 */
import { MAX_AI_EXTRACT_SCHEMA_DEPTH, MAX_AI_REFERENCE_KIND_CHARS } from '../config/constants.js'
import { EXACT_KEYWORD, REF_KEYWORD, TYPE_ONLY_KEYWORDS } from './schema_check.js'

/** What a host declares. Named options, so a field added later is not a break. */
export interface ExtractSchema {
  /**
   * The name the model is forced to call. It is a tool name on the wire, so it
   * lives in the character set every dialect accepts, and it is what the audit
   * row and the guard metadata record.
   */
  readonly name: string
  /** What the model is told this schema is for. Optional; the prompt is the host's. */
  readonly description?: string | undefined
  /** The JSON Schema subset, with an object at the root. */
  readonly schema: Readonly<Record<string, unknown>>
}

/** A declaration that has been checked, with everything derived from it. */
export interface CompiledExtractSchema {
  readonly name: string
  readonly description: string | undefined
  /** The schema as declared, annotations included. This is what validation walks. */
  readonly schema: Readonly<Record<string, unknown>>
  /** The same schema with `x-` annotations removed. This is what goes to a provider. */
  readonly wireSchema: Readonly<Record<string, unknown>>
  /** Dotted paths of every field marked exact, in declaration order. */
  readonly exactFields: readonly string[]
  /**
   * Every field marked `x-ref`, in declaration order, with the host's word for what
   * it names. Derived at boot for the same reason `exactFields` is: the request path
   * must never walk a schema to find out what to check.
   */
  readonly referenceFields: readonly ReferenceField[]
}

/**
 * One hop of a compiled path: read `key`, then descend `arrayDepth` array levels.
 *
 * Emitted by the compile walk, which is also what builds the dotted string, so the
 * two cannot disagree about what a path means. They used to. The walk appends one
 * `[]` per `items` level, so an array of arrays compiles to `tables[][]`; the reader
 * stripped exactly one suffix, looked for a property literally named `tables[]`, did
 * not find it, and RETURNED — leaving the gate to report that the answer carried no
 * identifiers at all. A grammar with two implementations is a grammar with two
 * opinions, and this one failed open, so the second implementation is gone rather
 * than corrected.
 */
export interface ExtractPathStep {
  readonly key: string
  /** Array levels to descend after reading `key`. Zero for a plain property. */
  readonly arrayDepth: number
}

/** One field that names something the host has to be able to find. */
export interface ReferenceField {
  readonly path: string
  readonly kind: string
  /** The same path, pre-resolved, so the request path never parses a string. */
  readonly steps: readonly ExtractPathStep[]
  /**
   * Whether the host's schema names this field in its parent's `required` array.
   *
   * X7(d), and it is derived here because here is the only place that can see it: required-ness
   * is a property of the PARENT in JSON Schema, so the field itself carries no trace of it and
   * the request path has no way to ask. The gate needs it because an empty identifier means two
   * different things: on an optional field it is a field the model left blank, and on a required
   * one it is an identifier the model was obliged to produce and did not, which is an unresolved
   * reference rather than an absent one. Both used to be silently DROPPED from the collection,
   * so neither was checked and neither was recorded.
   */
  readonly required: boolean
}

/** Tool names every dialect accepts, and the bound each of them enforces. */
const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/

/**
 * Check a declaration and derive everything the request path needs from it.
 *
 * Throws `TypeError`, not an `AIException`: this is a host writing a schema, not
 * a client sending a request, and the difference matters to whoever reads the
 * stack. Boot is the right place to call it.
 */
export function compileExtractSchema(declaration: ExtractSchema): CompiledExtractSchema {
  if (typeof declaration !== 'object' || declaration === null) {
    throw new TypeError('compileExtractSchema: a schema declaration must be an object')
  }
  const { name, description, schema } = declaration

  if (typeof name !== 'string' || !TOOL_NAME.test(name)) {
    throw new TypeError(
      `compileExtractSchema: the schema name must match ${TOOL_NAME.source}; it travels as a ` +
        `tool name and every provider dialect bounds it`
    )
  }
  if (description !== undefined && typeof description !== 'string') {
    throw new TypeError(`compileExtractSchema: ${name}.description, when set, must be a string`)
  }
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema)) {
    throw new TypeError(`compileExtractSchema: ${name}.schema must be an object`)
  }
  if (schema.type !== 'object') {
    throw new TypeError(
      `compileExtractSchema: ${name}.schema must declare type: 'object' at the root; an ` +
        `extraction answers with named fields, and every provider dialect requires it`
    )
  }
  if (typeof schema.properties !== 'object' || schema.properties === null) {
    throw new TypeError(
      `compileExtractSchema: ${name}.schema must declare properties; a schema with none ` +
        `validates nothing and would accept an empty answer as a complete one`
    )
  }

  const exactFields: string[] = []
  const referenceFields: ReferenceField[] = []
  // THE ROOT IS NOT REQUIRED BY ANYBODY, which is the truthful seed rather than a convenience:
  // nothing contains the root, so no parent names it, and a root marked `x-ref` is refused
  // earlier anyway because the root must be an object with properties.
  inspect(schema, name, name, { exactFields, referenceFields }, 0, [], false)

  return {
    name,
    description,
    schema,
    wireSchema: stripAnnotations(schema) as Readonly<Record<string, unknown>>,
    exactFields,
    referenceFields,
  }
}

/**
 * Walk the declaration, collecting exact fields and refusing a shape the
 * validator could not honour. The depth bound is the one that matters at
 * runtime: the validator recurses in step with the schema, so a schema bounded
 * here is a recursion bounded there.
 */
function inspect(
  node: unknown,
  path: string,
  schemaName: string,
  collected: { exactFields: string[]; referenceFields: ReferenceField[] },
  depth: number,
  /** The hops taken to reach `node`, built on the same edges that build `path`. */
  steps: readonly ExtractPathStep[],
  /**
   * Whether the PARENT named this node in its `required` array. X7(d).
   *
   * Threaded rather than read off the node, because in JSON Schema required-ness is the parent's
   * statement about its property and the property itself carries no trace of it.
   *
   * An `items` level INHERITS and a properties level does not, which is not an inconsistency: a
   * required array OF identifiers has its `items` node as the reference field itself, so the
   * array's requiredness is the only statement there is about it, while a required array of
   * objects says nothing about whether any of those objects' properties must be there. That
   * second half is `items.required`'s business and the properties level recomputes from it. A
   * spec written the other way round is in `behavior_reference_gate.spec.ts` with both rows.
   */
  required: boolean
): void {
  if (typeof node !== 'object' || node === null || Array.isArray(node)) return
  if (depth > MAX_AI_EXTRACT_SCHEMA_DEPTH) {
    throw new TypeError(
      `compileExtractSchema: ${path} nests deeper than ${MAX_AI_EXTRACT_SCHEMA_DEPTH} levels; ` +
        `the validator walks the schema, so its depth is what bounds the recursion`
    )
  }
  const record = node as Record<string, unknown>

  const mark = record[EXACT_KEYWORD]
  if (mark !== undefined) {
    if (typeof mark !== 'boolean') {
      throw new TypeError(`compileExtractSchema: ${path}.${EXACT_KEYWORD} must be a boolean`)
    }
    if (mark) {
      if (record.type !== 'string') {
        throw new TypeError(
          `compileExtractSchema: ${path} is marked ${EXACT_KEYWORD} but declares ` +
            `type: ${JSON.stringify(record.type)}. A field with numeric consequence travels as ` +
            `a string: JSON.parse turns 1234.10 into a float before any validator sees it, and ` +
            `that lost cent is a reconciliation that does not balance, not a formatting detail`
        )
      }
      collected.exactFields.push(relativePath(path, schemaName))
    }
  }

  const ref = record[REF_KEYWORD]
  if (ref !== undefined) {
    if (typeof ref !== 'string' || ref.trim().length === 0) {
      throw new TypeError(
        `compileExtractSchema: ${path}.${REF_KEYWORD} must be a non-empty string naming what the ` +
          `field refers to; it is what the resolver switches on, and a boolean would make one ` +
          `resolver serve every kind of identifier by guessing from the path`
      )
    }
    if (ref.length > MAX_AI_REFERENCE_KIND_CHARS) {
      throw new TypeError(
        `compileExtractSchema: ${path}.${REF_KEYWORD} is longer than ` +
          `${MAX_AI_REFERENCE_KIND_CHARS} characters`
      )
    }
    if (record.type !== 'string') {
      throw new TypeError(
        `compileExtractSchema: ${path} is marked ${REF_KEYWORD} but declares ` +
          `type: ${JSON.stringify(record.type)}. An identifier travels as a string for the same ` +
          `reason an exact field does: JSON.parse rounds a long numeric id, and a rounded id ` +
          `resolves to the wrong row or to none`
      )
    }
    collected.referenceFields.push({
      path: relativePath(path, schemaName),
      kind: ref,
      steps,
      required,
    })
  }

  // A CONSTRAINT WITH NO TYPE, REFUSED AT BOOT AS WELL AS AT THE WALK. The walk is
  // where the rule has to live, because `validateAgainstSchema` is shared with the
  // tool seam and no tool schema is compiled here; this is the half that turns a
  // silent no-op into a deploy failure naming the node, rather than a per-request
  // surprise on whichever field a model happens to answer first. The keyword list is
  // IMPORTED from the checker that enforces it, so the two cannot drift: a rule here
  // naming its own five would be a second opinion about what the walk reads.
  if (record.type === undefined) {
    const unreachable = TYPE_ONLY_KEYWORDS.filter((keyword) => record[keyword] !== undefined)
    if (unreachable.length > 0) {
      throw new TypeError(
        `compileExtractSchema: ${path} declares ${unreachable.join(', ')} with no \`type\`. The ` +
          `validator reads ${unreachable.length === 1 ? 'that keyword' : 'those keywords'} only ` +
          `inside a declared type, so the constraint would be enforced by nothing and the field ` +
          `would be accepted unbounded. Declare the type the keyword belongs to, or remove it`
      )
    }
  }

  const properties = record.properties
  if (typeof properties === 'object' && properties !== null) {
    // X7(d). The parent's own statement about which of its properties must be there, read as a
    // SET of strings and nothing else: `required` is a caller-adjacent part of a host's schema
    // object, so a non-array or an array of non-strings has to come out as "nothing is required"
    // rather than as a crash in a function that runs at boot. A host that wrote it wrongly is
    // already refused by the validator the compiled schema is handed to.
    const names = new Set(
      Array.isArray(record.required)
        ? record.required.filter((name): name is string => typeof name === 'string')
        : []
    )
    for (const [key, child] of Object.entries(properties as Record<string, unknown>)) {
      inspect(
        child,
        `${path}.${key}`,
        schemaName,
        collected,
        depth + 1,
        [...steps, { key, arrayDepth: 0 }],
        names.has(key)
      )
    }
  }
  if (record.items !== undefined) {
    // An `items` level descends INTO whatever the current step already reads, so it
    // deepens that step rather than adding one. This is the edge that appends `[]` to
    // the string, and doing both here is the point: one edge, one meaning.
    //
    // It inherits `required` for the reason the parameter's docblock gives: the array's
    // presence is the parent's statement, and an element the model did produce under a
    // required array is one the host obliged itself to resolve.
    inspect(
      record.items,
      `${path}[]`,
      schemaName,
      collected,
      depth + 1,
      deepenLast(steps),
      required
    )
  }
}

/**
 * Add one array level to the last hop. An `items` at the root has no hop to deepen,
 * and cannot arise either: `compileExtractSchema` refuses a schema whose root is not
 * an object with properties. Returning the list untouched keeps that impossible case
 * from becoming a crash in a compile step that runs at boot.
 */
function deepenLast(steps: readonly ExtractPathStep[]): readonly ExtractPathStep[] {
  const last = steps[steps.length - 1]
  if (last === undefined) return steps
  return [...steps.slice(0, -1), { key: last.key, arrayDepth: last.arrayDepth + 1 }]
}

/**
 * A deep copy with every `x-` annotation removed.
 *
 * A copy rather than a mutation because the declaration is the host's object and
 * may well be a module-level constant; handing back a mutated version of
 * somebody else's constant is the kind of thing that is discovered a long way
 * from here.
 */
function stripAnnotations(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripAnnotations)
  if (typeof value === 'object' && value !== null) {
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (key.startsWith('x-')) continue
      out[key] = stripAnnotations(child)
    }
    return out
  }
  return value
}

/**
 * A path relative to the schema root, which is the vocabulary every derived list
 * uses: the walk carries the schema name as its prefix, and nothing downstream
 * wants it. One function, so exact fields and reference fields can never disagree
 * about what a path looks like.
 */
function relativePath(path: string, schemaName: string): string {
  return path === schemaName ? path : path.slice(schemaName.length + 1)
}
