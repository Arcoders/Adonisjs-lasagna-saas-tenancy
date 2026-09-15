// MFT-02: one schema record, readers per field, manifest type DERIVED from it.
export const MANIFEST_FIELDS = ['migrations', 'perTenantMigrations', 'requires', 'migrationCapabilities', 'formerPackageNames'] as const
type Field = (typeof MANIFEST_FIELDS)[number]
type FieldReader<T = unknown> = (raw: unknown, ctx: { satellite: string }) => T
export const MANIFEST_SCHEMA = {
  migrations: (raw) => String(raw),
  perTenantMigrations: (raw) => (raw === undefined ? undefined : String(raw)),
  requires: (raw) => (Array.isArray(raw) ? raw.map(String) : []),
  migrationCapabilities: (raw) => (raw ?? {}) as Record<string, string[]>,
  formerPackageNames: (raw) => (Array.isArray(raw) ? raw.map(String) : []) as readonly string[],
} satisfies Record<Field, FieldReader>
export type SatelliteManifest = { readonly [K in Field]: ReturnType<(typeof MANIFEST_SCHEMA)[K]> }
// heterogeneous derivation survives: this must typecheck with precise field types
export const probe: SatelliteManifest['migrationCapabilities'] = { billing: ['stubs/migrations'] }
export const probe2: SatelliteManifest['requires'] = ['quotas']
// @ts-expect-error  MFT-02 mutant: a field in the array with no reader does not compile
export const MISSING = { migrations: (r: unknown) => String(r) } satisfies Record<Field, FieldReader>
