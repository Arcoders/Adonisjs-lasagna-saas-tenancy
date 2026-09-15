/**
 * Models the `/plugin` barrel (sdk/plugin.ts). A plugin author imports ONLY from here.
 * `PluginCapabilities` is exported as a type, so the class value is not reachable
 * (TS1361 on `new`), and `mintCapabilities` is not exported at all (TS2305 on import).
 * In the published package the same line is drawn by package.json#exports, which lists
 * twenty subpaths and no wildcard, so a deep import does not resolve from outside.
 */
export type { PluginCapabilities, PluginDb, ReadOnlyDb, ReadWriteDb, TrustLevel } from './capabilities.js'
export type { TenantAuthorizerV2, TenantAuthorizerEntryV2, Ctx, Tenant } from './authorizer_v2.js'
export { authorizerV2 } from './builders_v2.js'
export type { AuthorizerDecision } from '@old-core/services/authorizer_registry.js'
