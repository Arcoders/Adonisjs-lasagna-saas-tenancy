import { BaseModel } from '@adonisjs/lucid/orm'

/**
 * The shared backoffice schema, per-tenant: the base-class twin of `PerTenantBackofficePlane`, for a
 * model with no generated schema class to compose onto.
 *
 * It is the fourth base class, added by ISO-01's correction of 2026-09-15 together with the fourth
 * mixin. The first version of the invariant said "no shim can know it" of the scope axis and left it,
 * and ISO-02's `declare static` lines, to be written by hand on every per-tenant model: eighteen
 * lines with the emit scan as the only thing that would notice a missing one. It contradicted ISO-02,
 * whose per-tenant form by definition knows the axis.
 *
 * WHAT A MODEL EXTENDING THIS STILL OWES, because the compiler asks for it at `registerModel` and not
 * here: `tenantColumn`, `tenantNull` (ISO-14) and `platformRead` (ISO-13). No shim can know a column,
 * what a null in it means, or who may read the relation across tenants, so those three are the
 * model's own lines by construction rather than by convention.
 *
 * ```ts
 *   export default registerModel(
 *     class Invoice extends TenantBackofficeModel {
 *       static tenantColumn = 'tenant_id'
 *       static tenantNull = 'not-null' as const
 *       static platformRead = { grant: 'reporting:read' } as const
 *     }
 *   )
 * ```
 */
export class TenantBackofficeModel extends BaseModel {
  static connection = 'backoffice'
  /** Routed to the shared backoffice schema by the unified adapter. */
  static plane = 'backoffice' as const
  /** ISO-01's axis, the one declaration a shim CAN make for this form. */
  static scope = 'per-tenant' as const
}
