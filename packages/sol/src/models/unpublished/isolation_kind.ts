import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { Plane, ScopeAxis } from '../../types/isolation_kind.js'

/**
 * The two raw reads of ISO-01's statics, and the one place in this package that casts a model
 * constructor to look at them.
 *
 * WHY THE CAST IS ISOLATED HERE. Both functions have to read a property the TYPE claims is always
 * there, in order to answer that it is not: the compiler believes `Model.plane` is a `Plane` wherever
 * a mixin or a base class declared it, and both of the spellings ISO-01 forbids leave the value
 * `undefined` with that type intact. A reader written against the type cannot see that, so these two
 * read through `unknown` and answer `Plane | undefined`. Keeping the cast in an unpublished module
 * with two callers means `models/plane.ts` and `models/registry.ts` contain no cast at all, and a
 * third reader of a model's statics is a new line in this file rather than a new assertion somewhere.
 *
 * WHAT THIS FILE USED TO BE, because the name on the disk is the carried one. It held
 * `resolveIsolationKind`, whose body was `return declared ?? 'tenant'`, which is the defect ISO-01
 * names: the plane of a model nobody had thought about. The `??` is gone and the refusal belongs to
 * `planeOf`, a plane's worth of distance away, because a reader that both reads and decides is a
 * reader that can be given a default again in one edit. The path did not move because it is a landing
 * destination of wave 2's carry and rule 3 of `check-carried-diff.mjs` requires every one of the 280
 * to have its file.
 */

/**
 * The plane this model declared, as a value, or `undefined`. Never a default: the refusal is
 * `planeOf`'s and the constraint is `registerModel`'s.
 */
export function declaredPlane(modelConstructor: LucidModel): Plane | undefined {
  return (modelConstructor as unknown as { plane?: Plane } | undefined)?.plane
}

/**
 * The scope axis this model declared, as a value, or `undefined`.
 *
 * It answers `undefined` for a tenant-plane and a central-plane model too, where the absence is
 * CORRECT: the shared plane is the only plane that owes an axis, so the caller pairs this read with
 * the plane before deciding anything. The discovery scan is that caller.
 */
export function declaredScopeAxis(modelConstructor: LucidModel): ScopeAxis | undefined {
  return (modelConstructor as unknown as { scope?: ScopeAxis } | undefined)?.scope
}

/**
 * The tenant column this model declared, as a value, or `undefined`. ISO-02's read, here for the
 * reason the two above are: the declaration's type says `string` wherever it was written at all, and
 * the shadow spelling leaves that type intact over `undefined`.
 *
 * It is typed `unknown` rather than `string | undefined` so that the refusal can print what it read.
 * A model whose `tenantColumn` is a number or an empty string is as unusable as one with none, and a
 * reader that narrowed to `string | undefined` would turn those two into the same answer, which is
 * the conflation this whole cluster exists to refuse.
 */
export function declaredTenantColumn(modelConstructor: LucidModel): unknown {
  return (modelConstructor as unknown as { tenantColumn?: unknown } | undefined)?.tenantColumn
}
