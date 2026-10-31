import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { MiddlewareName } from '../sdk/brands.js'

/**
 * A route middleware a plugin injects, and the scope it attaches to.
 *
 * It lives here, in a directory `/plugin` owns, because a plugin author's registration is typed by
 * it and `tenant_middleware_registry.ts` must not be published: `24-layout.md`'s rule 9, through the `seam-types`
 * reason its row carries.
 */

/**
 * The tenant-middleware contract version: the shape of {@link TenantMiddlewareEntry}.
 * Bump as a MAJOR for a backward-incompatible change. INDEPENDENT of `satelliteApi`,
 * the facade `pluginApiVersion`, and the published version (plan: pluggable
 * request-path surface gets its own constant).
 */
export const TENANT_MIDDLEWARE_CONTRACT_VERSION = 1

/** The three route scopes a plugin middleware can attach to, mirroring the
 *  `router.tenant() / central() / universal()` helpers. */
export type TenantMiddlewareScope = 'tenant' | 'central' | 'universal'

/** A middleware handle. Either a bare `(ctx, next)` function or an object with a
 *  `handle(ctx, next)` method. Neither shape reaches `route.use()` raw: the router
 *  macros adapt both into the plain-function form the route executor invokes as
 *  `fn(ctx, next)` (an object would be executed as ParsedNamedMiddleware, whose
 *  handle receives the container resolver first). */
export type TenantMiddlewareHandle = (ctx: HttpContext, next: NextFn) => unknown | Promise<unknown>
export type TenantMiddleware = TenantMiddlewareHandle | { handle: TenantMiddlewareHandle }

/**
 * A registered tenant middleware. Discriminated by `kind`, all fields
 * `readonly`. `name` is branded (minted via `middlewareName()`), so a raw string
 * cannot reach this slot. Runs AFTER the core scope middleware (guard / central /
 * universal), so `request.tenant()` is already resolved when it executes.
 */
export interface TenantMiddlewareEntry {
  readonly kind: 'middleware'
  readonly name: MiddlewareName
  readonly middleware: TenantMiddleware
  /** Which route scope to attach to. Defaults to `tenant`. */
  readonly scope?: TenantMiddlewareScope
  /** Ascending run order within a scope; ties break by registration order. Defaults to 0. */
  readonly order?: number
  /** Contract version this middleware was built against (see {@link TENANT_MIDDLEWARE_CONTRACT_VERSION}). */
  readonly contractVersion?: number
}
