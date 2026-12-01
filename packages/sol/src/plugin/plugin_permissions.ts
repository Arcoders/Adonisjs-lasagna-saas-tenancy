import { assertNever } from '../sdk/assert_never.js'
import { modelName, type ModelName } from '../sdk/brands.js'
import { isSafeIdentifier } from '../sdk/identifier.js'

/**
 * A sensitive capability a plugin DECLARES it needs. It is shown to the operator
 * at install for explicit consent and cross-checked between manifest and spec by
 * the `check-plugin-permissions` guard, so the disclosure and the code cannot drift.
 *
 * DECLARING ONE IS WHAT GRANTS IT, which is PLT-02, and what each kind grants is in
 * `unpublished/plugin_permission_enforcement.ts`'s one table: `db_write` is the
 * `tenantPlane` of the capability an invocation holds, `scheduler` and `data_change`
 * are what admit their seams at boot, and `network_external` is declared unmediated
 * with its reason because sol stands between a plugin and the network nowhere.
 *
 * A discriminated union (never a bare `string[]`) so adding a sensitive
 * capability is a typed, exhaustively-handled change. The serializer's
 * `assertNever` makes an unhandled kind a compile error.
 */
export type PluginPermission =
  | { readonly kind: 'scheduler' }
  | { readonly kind: 'data_change'; readonly models: readonly ModelName[] }
  | { readonly kind: 'network_external' }
  | { readonly kind: 'db_write' }

/** All permission kinds, for docs/tests/exhaustiveness. */
export const PLUGIN_PERMISSION_KINDS = [
  'scheduler',
  'data_change',
  'network_external',
  'db_write',
] as const satisfies ReadonlyArray<PluginPermission['kind']>

/**
 * A kind the union has and the array above does not, which must be `never`.
 *
 * `satisfies ReadonlyArray<PluginPermission['kind']>` is a SUBSET check and says nothing about this
 * direction, so until the assertion below existed the array could sit at four members while the union
 * had five, and `PLUGIN_PERMISSION_ENFORCEMENT` is keyed on the ARRAY: discipline rule 12 keeps a
 * total map there because that is where the vocabulary lives. A fifth kind would therefore have left
 * the table total, the mint granting nothing for it, and the two `assertNever` switches satisfied by
 * adding two cases.
 *
 * MEASURED RATHER THAN ARGUED, and the measurement is the reason this is here rather than in a
 * comment. The plant was a fifth union member with both `assertNever` arms handled and the array left
 * alone, and `tsc` DID refuse it, at `assertSeamPermitted`'s `gating.includes(permission.kind)`:
 * `gating` is typed from the array and `permission.kind` from the union, so the arity of `includes`
 * caught it. That is the right refusal from the wrong place. Its message names neither the array nor
 * the table, and spelling the same predicate as `new Set(gating).has(...)`, which is what anybody
 * optimising that loop would write, takes the error away without touching a line of the invariant. A
 * compile claim resting on the argument type of `Array.prototype.includes` is not a mechanism.
 */
// @sol-invariant PLT-02 exhaustive
type UnlistedPermissionKind = Exclude<
  PluginPermission['kind'],
  (typeof PLUGIN_PERMISSION_KINDS)[number]
>

/**
 * The completeness assertion. `true` when the array is the whole union, and the missing kind's own
 * name when it is not, so the diagnostic reads `Type 'boolean' is not assignable to type
 * '"<the kind you forgot>"'` at this line.
 */
const _everyPermissionKindIsListed: UnlistedPermissionKind extends never
  ? true
  : UnlistedPermissionKind = true
void _everyPermissionKindIsListed
// @sol-invariant-end PLT-02

const DATA_CHANGE_PREFIX = 'data_change:'

/**
 * Serialize a permission to its canonical manifest wire form (a single string):
 * `scheduler` · `data_change:users,orders` · `network:external` · `db:write`.
 * The ONE place a permission becomes a string, so the wire grammar has a single
 * source. Exhaustive: a new kind without a case here fails to compile.
 */
export function serializePluginPermission(permission: PluginPermission): string {
  switch (permission.kind) {
    case 'scheduler':
      return 'scheduler'
    case 'data_change':
      return `${DATA_CHANGE_PREFIX}${permission.models.join(',')}`
    case 'network_external':
      return 'network:external'
    case 'db_write':
      return 'db:write'
    default:
      return assertNever(permission, 'plugin permission kind')
  }
}

/**
 * Parse a manifest wire string back into a typed permission, or `null` when it
 * is not a recognized permission (the caller drops it with a warning). The
 * inverse of {@link serializePluginPermission}. Hostile / malformed model
 * identifiers in a `data_change:` list invalidate the whole permission rather
 * than being silently trimmed, so a crafted manifest can't smuggle one through.
 */
export function parsePluginPermission(wire: string): PluginPermission | null {
  const value = wire.trim()
  if (value === 'scheduler') return { kind: 'scheduler' }
  if (value === 'network:external') return { kind: 'network_external' }
  if (value === 'db:write') return { kind: 'db_write' }
  if (value.startsWith(DATA_CHANGE_PREFIX)) {
    const raw = value
      .slice(DATA_CHANGE_PREFIX.length)
      .split(',')
      .map((m) => m.trim())
      .filter((m) => m.length > 0)
    if (raw.length === 0) return null // `data_change` with no models is meaningless
    if (!raw.every((m) => isSafeIdentifier(m))) return null
    return { kind: 'data_change', models: raw.map((m) => modelName(m)) }
  }
  return null
}

/** Serialize a list to wire form, preserving order. */
export function serializePluginPermissions(permissions: readonly PluginPermission[]): string[] {
  return permissions.map(serializePluginPermission)
}

/**
 * Parse a list of wire strings, dropping any unrecognized entry through `onDrop`
 * (so the manifest reader can warn). Mirrors the drop-with-warning contract the
 * rest of `readSatelliteManifest` uses.
 */
export function parsePluginPermissions(
  wire: readonly string[],
  onDrop: (value: string) => void = () => {}
): PluginPermission[] {
  const out: PluginPermission[] = []
  for (const entry of wire) {
    const parsed = parsePluginPermission(entry)
    if (parsed) out.push(parsed)
    else onDrop(entry)
  }
  return out
}

/**
 * Typed builders, the ONLY sanctioned way to populate the
 * `definePlugin({ permissions })` section, so the declared set is always well-formed and stays coherent
 * with the manifest wire form. `dataChange` mints every model through the
 * identifier guard (a hostile model name throws at authoring time). Mirrors the
 * section builders.
 */
export const permission = {
  /** The plugin registers a scheduled tick (phase B). */
  scheduler: (): PluginPermission => ({ kind: 'scheduler' }),
  /** The plugin subscribes to writes on the named models (phase C). */
  dataChange: (...models: string[]): PluginPermission => ({
    kind: 'data_change',
    models: models.map((m) => modelName(m)),
  }),
  /** The plugin makes outbound network calls to hosts outside the cluster. */
  networkExternal: (): PluginPermission => ({ kind: 'network_external' }),
  /** The plugin writes to the tenant database (needs operator trust). */
  dbWrite: (): PluginPermission => ({ kind: 'db_write' }),
} as const
