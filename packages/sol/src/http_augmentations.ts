import type { RouteGroup } from '@adonisjs/core/http'
import type { TenantMetadata, TenantModelContract } from './types/contracts.js'

/**
 * Callback handed to `router.tenant() / router.central() / router.universal()`.
 * Routes are declared via the global `router` import just as in any
 * `start/routes.ts`.
 */
export type RouteScopeCallback = () => void

/**
 * The shape of the three router scope macros. Each groups the routes its callback
 * declares under one scope middleware and returns the underlying `RouteGroup`, so a
 * caller can keep chaining `.prefix()`.
 */
export type RouterScopeMacro = (callback: RouteScopeCallback) => RouteGroup

/**
 * The shape of `request.tenant()`: resolve, validate, connect, and memoize the
 * request's tenant.
 *
 * Fail-closed on lifecycle: a soft-deleted or suspended tenant throws a 403
 * `TenantSuspendedException` even on routes that never ran the guard middleware, so
 * forgetting the guard on a route group cannot serve a suspended tenant. Admin and
 * recovery flows that legitimately need an inactive tenant opt in with
 * `{ allowInactive: true }`.
 */
export type TenantRequestMacro = <TMeta extends object = TenantMetadata>(options?: {
  allowInactive?: boolean
}) => Promise<TenantModelContract<TMeta>>

declare module '@adonisjs/core/http' {
  interface Router {
    /**
     * Group routes that REQUIRE a resolved tenant. Wraps the group in
     * `TenantGuardMiddleware`, which throws if the tenant cannot be resolved
     * or is suspended/deleted/not-ready.
     */
    tenant: RouterScopeMacro
    /**
     * Group routes that REQUIRE the absence of a resolved tenant. Wraps the
     * group in `CentralOnlyMiddleware`. Use for signup, marketing pages,
     * back-office UIs that should not be reachable from a tenant subdomain.
     */
    central: RouterScopeMacro
    /**
     * Group routes that work in BOTH contexts. Wraps the group in
     * `UniversalMiddleware`, which resolves the tenant when present but
     * never fails if absent. Use for shared login pages, status endpoints,
     * marketing pages that adapt per tenant when possible.
     */
    universal: RouterScopeMacro
  }

  interface HttpRequest {
    tenant: TenantRequestMacro
  }
}
