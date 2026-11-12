import type { AIToolHostDefinition } from './define_config.js'

/**
 * The one shape checker for a host tool definition, total over the composed type.
 *
 * Two checkers shipped before this module and they disagreed, which is the defect
 * rather than the untidiness. `validate_config.ts`'s `assertToolDefinition` refused a
 * boot registry on an empty description, an array `inputSchema`, a `mode` outside the
 * union, a non-boolean `requiresConfirmation` and a non-function `parseInput`;
 * `tool_gate.ts`'s `isValidToolDefinition` checked four fields and silently dropped on
 * none of those five. A host assigning its registry statically was held to one standard
 * and the same object arriving through `resolveTools` to another, and the sharpest of the
 * five is `mode`: a dynamic tool carrying `mode: 'write'` answered "not an action tool" to
 * every predicate that asks, so it was advertised to the model AND executable with no
 * kill-switch, no summary for a human and no confirmation. Neither checker looked at
 * `summarizeArgs` at all.
 *
 * WHAT FORCES THE TOTALITY, and it is the compiler rather than a scan. `FIELD_CHECKS` is a
 * `Record` over {@link TOOL_DEFINITION_FIELDS}, so a field named with no check does not
 * compile, and the two `AssertNever` lines below tie that list to
 * `keyof AIToolHostDefinition` in both directions. `keyof` crosses the
 * `extends AIToolDefinition` boundary, so a field added to the parent interface in
 * `ai_provider_contract.ts`, a different file with a different owner, is a compile error
 * here and not a field two checkers quietly ignore.
 *
 * WHAT STAYS A JUDGEMENT. Whether each field's check is the RIGHT check is not closed by
 * any of this, which is why the contract spec carries an absolute expected verdict per row
 * rather than asserting that the two entry points agree: they agreed on nothing before and
 * an agreement assertion stays green when both are wrong.
 *
 * WHY THE VERDICT IS AN OBJECT AND THE OLD NAME IS DELETED. A type predicate lets
 * `if (checker(x))` read as a boolean, and widening that into always-true is the shape this
 * bundle is named after. The replacement returns a discriminated verdict and the old symbol
 * is gone rather than edited, so every call site fails to resolve and is revisited. The
 * residue is honest: `if (checkToolDefinition(x))` would be always-true and no type here
 * stops somebody writing it, so both call sites read `kind` through an exhaustive switch.
 */

/**
 * Every field of the composed definition, named once. The order is the order a verdict
 * reports, so a tool malformed in two places names the same field on every run.
 */
export const TOOL_DEFINITION_FIELDS = [
  'name',
  'description',
  'inputSchema',
  'mode',
  'handler',
  'requiresConfirmation',
  'summarizeArgs',
  'parseInput',
] as const

export type ToolDefinitionField = (typeof TOOL_DEFINITION_FIELDS)[number]

/** Resolves only when its argument is `never`, so a non-empty difference is a compile error. */
type AssertNever<T extends never> = T

/**
 * The two directions, as types rather than as a scan. NEITHER IS DEAD CODE: each resolves
 * only while its `Exclude` is empty, so a field the parent interface gains and a field this
 * module keeps after the interface drops it are both compile errors right here. Deleting
 * them because nothing reads them removes the whole mechanism, which is why
 * `ToolDefinitionFieldsAreTheInterface` reads both and the contract spec asserts the same
 * property a second time at runtime off the AST.
 */
type NoUnnamedField = AssertNever<Exclude<keyof AIToolHostDefinition, ToolDefinitionField>>
type NoStaleField = AssertNever<Exclude<ToolDefinitionField, keyof AIToolHostDefinition>>
type ToolDefinitionFieldsAreTheInterface = [NoUnnamedField, NoStaleField]

/**
 * What a well-formed value of each field looks like, as the CLAUSE that follows the field
 * name in a boot message.
 *
 * A check returns `null` for admitted and otherwise that clause, so the two call sites
 * compose their own sentence: the validator a `fail()` naming the registry index, the gate
 * a guard event carrying one reason word. The clause rather than a bare expectation,
 * because an optional field reads ", when set, must be a boolean" and a required one
 * "must be a non-empty string", and those are the sentences hosts already receive.
 */
const FIELD_CHECKS: Record<ToolDefinitionField, (value: unknown) => string | null> = {
  name: (value) =>
    typeof value === 'string' && value.length > 0 ? null : ' must be a non-empty string',
  description: (value) =>
    typeof value === 'string' && value.length > 0 ? null : ' must be a non-empty string',
  inputSchema: (value) => (isPlainRecord(value) ? null : ' must be an object (a JSON Schema)'),
  mode: (value) =>
    value === undefined || value === 'read' || value === 'action'
      ? null
      : ", when set, must be 'read' or 'action'",
  handler: (value) =>
    typeof value === 'function' ? null : ' must be a function (args, ctx) => Promise',
  // D4-I3 narrowed the field to `?: true`, so `false` is refused BY NAME here rather than
  // typechecking clean and meeting a 403 on the first call. A host with no types reaches
  // `actionRefusalFor`'s runtime arm instead, and both doors say the same thing.
  requiresConfirmation: (value) =>
    value === undefined || value === true
      ? null
      : ', when set, must be `true`; `false` is not supported, because with no ' +
        'confirmation there is no nonce to fence the effect by',
  summarizeArgs: (value) =>
    value === undefined || typeof value === 'function'
      ? null
      : ', when set, must be a function (args) => string',
  parseInput: (value) =>
    value === undefined || typeof value === 'function'
      ? null
      : ', when set, must be a function (raw) => args',
}

/** An object that is neither null nor an array. An array `inputSchema` is the case that shipped. */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The verdict on one candidate definition.
 *
 * `field` is `'definition'` when the value is not an object at all, which belongs to no
 * field, and otherwise the first named field that failed.
 */
export type ToolDefinitionVerdict =
  | { readonly kind: 'ok' }
  | {
      readonly kind: 'malformed'
      readonly field: ToolDefinitionField | 'definition'
      readonly clause: string
    }

/**
 * Decide whether `value` is a usable {@link AIToolHostDefinition}.
 *
 * The only function in the package that decides this. It admits and refuses; it never
 * repairs, so no caller receives a value this did not see.
 */
export function checkToolDefinition(value: unknown): ToolDefinitionVerdict {
  if (!isPlainRecord(value)) {
    return { kind: 'malformed', field: 'definition', clause: ' must be a tool definition object' }
  }
  for (const field of TOOL_DEFINITION_FIELDS) {
    const clause = FIELD_CHECKS[field](value[field])
    if (clause !== null) return { kind: 'malformed', field, clause }
  }
  return { kind: 'ok' }
}
