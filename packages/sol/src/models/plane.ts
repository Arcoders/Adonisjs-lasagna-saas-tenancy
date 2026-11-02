import { Exception } from '@adonisjs/core/exceptions'
import type { LucidModel } from '@adonisjs/lucid/types/model'
import { ISOLATION_PLANES, type Plane } from '../types/isolation_kind.js'
import { declaredPlane } from './unpublished/isolation_kind.js'

/**
 * ISO-01's total read: the one function that turns a model constructor into a plane, and the refusal
 * it answers with when the model declared none.
 *
 * THE DEFAULT IT REPLACES IS THE WHOLE INVARIANT. The old core read the static and answered
 * `declared ?? 'tenant'` (`isolation_kind.ts:24`), so a model nobody had thought about was routed to
 * per-tenant storage silently, and the guard could not tell an omission from a design. That is the
 * R6 shape this bundle counts 39 times: an absence folded into the same representation as a real
 * answer. `planeOf` is total over `'tenant' | 'backoffice' | 'central' | undefined` and the fourth
 * arm throws, naming the model.
 *
 * WHY A `switch` WITH `assertNever` IS NOT THIS FUNCTION, which ISO-01's own Mechanism field says and
 * is easy to get wrong: a `switch` over the three literals with an `assertNever` default does not SEE
 * the fourth value. The compiler believes the static is a `Plane` wherever a shim declared it, so the
 * exhaustive switch is exhaustive over a type that lies about the runtime, and `assertNever(value)`
 * on `undefined` compiles only because the type says it cannot happen. The membership test below asks
 * the ARRAY instead, so the fourth arm is reachable code rather than a type-level impossibility.
 *
 * WHY THE COMPILER IS NOT ENOUGH, stated here because a reader of `registerModel` will ask. A static
 * cannot be forced on a subclass: `abstract static` is not a spelling TypeScript has, and both
 * `static plane: Plane` with no initializer and `declare static plane: Plane` compile clean while
 * emitting `static plane;` or nothing, leaving the value `undefined` and the type `Plane` (observed by
 * the audit roadmap's step 0c probe). So the force is `registerModel`'s constraint at the one place a
 * model is passed as a value, the emit scan over the compiled output, and this refusal on the model's
 * first query. The three close it together and none of them closes it alone.
 *
 * THE CLASS IS A NAMED EXPORT AND NOT A DEFAULT ONE, unlike the eleven in `src/exceptions/`:
 * `export *` does not re-export a default binding, so a default here would publish nothing through
 * `/models`' barrel, and a module that names an entry and publishes nothing is the finding MFT-07's
 * scan exists for.
 */
// @sol-invariant ISO-01 exhaustive
export class PlaneUndeclaredError extends Exception {
  static readonly status = 500
  static readonly code = 'E_PLANE_UNDECLARED'

  constructor(modelName: string, read: unknown) {
    super(
      `Model "${modelName}" declares no isolation plane, so sol will not route a query for it. ` +
        `Declare it as a VALUE, \`static plane = 'tenant' as const\`, or compose one of the plane ` +
        `mixins (TenantPlane, BackofficePlane, PerTenantBackofficePlane, CentralPlane) or extend one ` +
        `of the base classes, which write it for you. Read back ${JSON.stringify(read)}; note that ` +
        `\`static plane: 'tenant'\` with no initializer compiles and emits \`static plane;\`, which ` +
        `reads undefined at runtime while its type says otherwise.`
    )
  }
}

/**
 * The plane this model declared, or a refusal. Called by the adapter on every routing, so it stays a
 * membership test over a frozen array and allocates nothing.
 *
 * It takes `LucidModel` rather than `PlaneDeclaredModel` on purpose: its whole job is to answer for a
 * model the constraint never saw, which is the class ISO-01 says keeps a spelling, a model that is
 * never registered and never listed.
 */
export function planeOf(modelConstructor: LucidModel): Plane {
  const read = declaredPlane(modelConstructor)
  if (read !== undefined && (ISOLATION_PLANES as readonly string[]).includes(read)) {
    return read as Plane
  }
  throw new PlaneUndeclaredError(modelConstructor?.name ?? '<anonymous>', read)
}
// @sol-invariant-end ISO-01
