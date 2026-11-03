import type { PlatformRead, TenantNullMeaning } from '../types/tenant_null.js'

/**
 * One shared-plane relation as its model declared it, over the two arms ISO-01's `ScopeDeclared`
 * carries.
 *
 * THE TYPE IS PUBLISHED AND THE DERIVATION IS NOT, which is the arrangement `ProtectedRelation`
 * already has and which ABI-08 forced on this change's first golden run: `renderPoliciesFor` is
 * published from `/isolation` so a spec can install exactly what the renderer emits, and a published
 * signature naming a declaration no entry publishes is what that gate refuses.
 * `unpublished/shared_plane_relations.ts` carries the readers that produce these values, the refusals
 * they raise, and the measurement behind which registry they read.
 *
 * The union is the declaration's own union and not a flattened object with optional members, for the
 * reason `ScopeDeclared` gives: a platform-scoped relation has no tenant column, no null meaning and
 * no platform-read declaration, and optional members would make "I did not say" spellable again on
 * the one plane where it is the whole question. A reader that needs the per-tenant fields narrows on
 * `scope` and the compiler holds it to that.
 */
export type SharedPlaneRelation =
  | {
      readonly scope: 'per-tenant'
      readonly relation: string
      readonly tenantColumn: string
      readonly tenantNull: TenantNullMeaning
      readonly platformRead: PlatformRead
      readonly model: string
    }
  | {
      readonly scope: 'platform'
      readonly relation: string
      readonly reason: string
      readonly model: string
    }
