import { BaseModel } from '@adonisjs/lucid/orm'

/**
 * Per-tenant storage, for a model with no generated schema class to compose `TenantPlane` onto.
 *
 * ISO-01: the static is written as a VALUE with `as const`, never `static plane: Plane = 'tenant'`.
 * The annotation would widen the static's type to the whole vocabulary, and `registerModel`'s
 * constraint is a union over the three literals, so every subclass of this class would stop
 * satisfying it. That is the same trap as the annotation with no initializer, one type-system layer
 * up, and this one the compiler catches at the choke rather than the emit scan at build time.
 */
export class TenantBaseModel extends BaseModel {
  /** Routed to per-tenant storage by the active IsolationDriver. */
  static plane = 'tenant' as const
}
