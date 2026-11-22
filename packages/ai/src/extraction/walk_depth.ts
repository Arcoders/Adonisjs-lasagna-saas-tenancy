/**
 * The depth a value walk is at, as a value no caller can produce by accident.
 *
 * ## Why this is a brand and not a `number`
 *
 * Two walks rebuild a model-authored value, `deepSanitize` here and `deepFreeze` in
 * the extract controller, and neither carried a depth at all: a value nested past
 * the engine's stack arrived as an uncaught `RangeError` and left as an untyped 500,
 * while the bounded walk that DOES exist, `auditNode`'s `MAX_AUDIT_DEPTH`, sat two
 * functions away in the same file.
 *
 * The obvious repair is a second parameter, `depth: number`, and it was measured and
 * it fails. Both walks recurse over arrays through `value.map(deepSanitize)`, and
 * `.map` passes `(element, index)`: under this repo's own `tsc --strict` a
 * `(value: unknown, depth: number)` function is assignable to that callback position
 * and the ARRAY INDEX silently becomes the depth. So a value nested through
 * single-element arrays walks for ever with a depth that is zero at every level,
 * which is the one shape the bound would have to catch. The brand turns both of
 * those lines into `TS2345`, because `number` is not assignable to `WalkDepth`,
 * while `value.map((item) => deepSanitize(item, next(depth)))` compiles.
 *
 * ## Why it lives in a module of its own
 *
 * The two consumers sit in different modules and one of them, the controller,
 * already imports from the other. A brand minted inside its own consumer is a proof
 * the consumer writes for itself, and a type-only cycle between them is a cycle a
 * later author breaks by moving the wrong half. So the mint is here, imports
 * nothing but the bound, and is what both of them ask.
 */
import { MAX_AI_VALUE_WALK_DEPTH } from '../config/constants.js'

/**
 * The brand key, NOT exported, which is what makes the type unforgeable from
 * outside this module except through an `as` cast. The cast is the one route back
 * and is what `check-ai-invariant-13.mjs` reads, on the same footing as every other
 * brand in this package.
 */
declare const WALK_DEPTH: unique symbol

/** A depth one of the two mints below produced. Assignable to `number`, so arithmetic reads it. */
export type WalkDepth = number & { readonly [WALK_DEPTH]: 'walk' }

/** Where every walk starts. The only depth a caller outside a walk can name. */
export const WALK_ROOT = 0 as WalkDepth

/**
 * One level down, or a refusal.
 *
 * The refusal is HERE rather than at each walk's head, which is the whole reason
 * this is a function and not an increment. A bound checked by its callers is a bound
 * each caller can forget, and the two walks that need it are the two that forgot to
 * have one at all. Throwing the checker's own error rather than a `RangeError` is
 * what makes the refusal typed: the extraction path maps a `SchemaCheckError` of
 * kind `schema` to a code, so a value too deep to rebuild becomes an answer that was
 * refused instead of a request that crashed.
 *
 * It is a `SchemaCheckError` of kind `shape` and not `schema`, because the fault is
 * the VALUE's: the schema may be fine and the model, or a host validator, returned
 * something deeper than this deployment will walk. That routing is what makes it
 * re-askable, which is correct here and is the distinction X3 landed.
 */
export function nextDepth(depth: WalkDepth, path: string): WalkDepth {
  const next = depth + 1
  if (next > MAX_AI_VALUE_WALK_DEPTH) {
    throw new WalkTooDeepError(
      `${path} nests deeper than ${MAX_AI_VALUE_WALK_DEPTH} levels, which is as deep as a value ` +
        `this package will rebuild; the answer is refused rather than walked`
    )
  }
  return next as WalkDepth
}

/**
 * The refusal `nextDepth` raises, declared here so this module imports no checker.
 *
 * `schema_check.ts` catches it and re-raises it as its own `SchemaCheckError`, which
 * keeps the dependency pointing one way: the mint knows nothing about the validator,
 * and the validator owns its own error vocabulary. A shared error class would have
 * made this module import the thing that imports it.
 */
export class WalkTooDeepError extends Error {}
