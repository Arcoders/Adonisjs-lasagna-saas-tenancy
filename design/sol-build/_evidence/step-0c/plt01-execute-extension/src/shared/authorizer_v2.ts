/**
 * PLT-01's callback spelling: `authorize(ctx, tenant)` becomes `authorize(ctx, tenant, caps)`.
 * The HttpContext and tenant types are taken from the OLD core's own `TenantAuthorizer`
 * (authorizer_registry.ts:41-44) through `Parameters<>`, so this file changes nothing
 * about them and resolves `@adonisjs/core/http` through the old core's node_modules.
 */
import type { TenantAuthorizer, AuthorizerDecision } from '@old-core/services/authorizer_registry.js'
import type { AuthorizerName } from '@old-core/sdk/brands.js'
import type { PluginCapabilities } from './capabilities.js'

export type Ctx = Parameters<TenantAuthorizer>[0]
export type Tenant = Parameters<TenantAuthorizer>[1]

export type TenantAuthorizerV2 = (
  ctx: Ctx,
  tenant: Tenant,
  caps: PluginCapabilities
) => AuthorizerDecision | Promise<AuthorizerDecision>

/** The old core's entry (authorizer_registry.ts:52-60) with `authorize` re-typed. */
export interface TenantAuthorizerEntryV2 {
  readonly kind: 'authorizer'
  readonly name: AuthorizerName
  readonly authorize: TenantAuthorizerV2
  readonly contractVersion?: number
  readonly order?: number
}
