// ISO-02: narrow inherited statics to `never` on a subclass, Lucid-shaped base.
type QB<T> = { where(c: string, v: unknown): QB<T>; first(): Promise<T | null> }
export type LucidModel = typeof BaseModel
export class BaseModel {
  static query<T extends LucidModel>(this: T): QB<InstanceType<T>> { return null as any }
  static find<T extends LucidModel>(this: T, id: string): Promise<InstanceType<T> | null> { return null as any }
  static create<T extends LucidModel>(this: T, v: object): Promise<InstanceType<T>> { return null as any }
}
declare const scopeBrand: unique symbol
export type ActiveTenantScope = { readonly [scopeBrand]: true; readonly tenantId: string }

// Probe written 2026-09-14. This class name predates the naming decision of 2026-09-15 in
// 06-isolation.md ISO-01 (`TenantBackofficeModel` for the base class, `PerTenantBackofficePlane` for
// the mixin) and is not the published spelling.
export abstract class PerTenantBackofficeModel extends BaseModel {
  static tenantColumn = 'tenant_id'
  // variant A: `declare` so nothing is emitted at runtime
  declare static query: never
  declare static find: never
  declare static create: never
  static forTenant<T extends typeof PerTenantBackofficeModel>(this: T, scope: ActiveTenantScope): QB<InstanceType<T>> {
    // reach the inherited static despite the narrowing on this class
    return (BaseModel.query as (this: T) => QB<InstanceType<T>>).call(this).where(this.tenantColumn, scope.tenantId)
  }
}
export class BillingCustomer extends PerTenantBackofficeModel { declare id: string }

declare const scope: ActiveTenantScope
// @ts-expect-error  ISO-02 mutant: unscoped query must not compile
BillingCustomer.query()
// @ts-expect-error  ISO-02 mutant: unscoped find must not compile
BillingCustomer.find('x')
// @ts-expect-error  ISO-02 mutant: unscoped create must not compile
BillingCustomer.create({})
// null mutant: scoped access compiles
export const ok1 = BillingCustomer.forTenant(scope).first()

// variant B: WITHOUT `declare`, which is what a hurried implementer writes
export abstract class VariantB extends BaseModel {
  static query: never
}
