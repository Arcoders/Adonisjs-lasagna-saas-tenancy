// ISO-09 / ISO-05: a driver may declare `row-scope` only for a plane whose PLANE_ROW_SCOPE entry is armed.
export const ISOLATION_PLANES = ['tenant', 'backoffice', 'central'] as const
export type Plane = (typeof ISOLATION_PLANES)[number]
type GucSetter = (trx: unknown) => Promise<void>
type MigrationId = string & { readonly __m: true }
type PlaneRowScope =
  | { readonly rowScope: true; readonly guc: string; readonly set: GucSetter; readonly installedBy: MigrationId }
  | { readonly rowScope: false; readonly reason: string }
export const PLANE_ROW_SCOPE = {
  tenant: { rowScope: true, guc: 'app.tenant_id', set: async () => {}, installedBy: 'm1' as MigrationId },
  backoffice: { rowScope: true, guc: 'app.backoffice_tenant_id', set: async () => {}, installedBy: 'm2' as MigrationId },
  central: { rowScope: false, reason: 'platform rows only' },
} as const satisfies Record<Plane, PlaneRowScope>

type RowScopeCapable = { [P in Plane]: (typeof PLANE_ROW_SCOPE)[P] extends { rowScope: true } ? P : never }[Plane]
type Protection<P extends Plane> =
  | { backstop: 'schema' } | { backstop: 'database' } | { backstop: 'none'; reason: string }
  | (P extends RowScopeCapable ? { backstop: 'row-scope' } : never)
export type DriverProtection = { readonly [P in Plane]: Protection<P> }

export const schemaPg: DriverProtection = {
  tenant: { backstop: 'schema' },
  backoffice: { backstop: 'row-scope' },
  central: { backstop: 'none', reason: 'platform' },
}
export const rowscopePg: DriverProtection = {
  tenant: { backstop: 'row-scope' },
  backoffice: { backstop: 'row-scope' },
  central: { backstop: 'none', reason: 'platform' },
}
export const bad: DriverProtection = {
  tenant: { backstop: 'schema' },
  backoffice: { backstop: 'schema' },
  // @ts-expect-error  ISO-09 mutant: central has no GUC entry, so row-scope is not assignable
  central: { backstop: 'row-scope' },
}
// @ts-expect-error  ISO-05 mutant: a driver forgetting a plane does not compile
export const incomplete: DriverProtection = { tenant: { backstop: 'schema' }, backoffice: { backstop: 'schema' } }
