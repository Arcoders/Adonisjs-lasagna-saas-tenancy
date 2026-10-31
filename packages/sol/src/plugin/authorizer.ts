import type { HttpContext } from '@adonisjs/core/http'
import type { AuthorizerName } from '../sdk/brands.js'
import type { TenantModelContract } from '../types/contracts.js'

/**
 * The tenant-access authorizer chain, as a plugin author writes one.
 *
 * It lives here, in a directory `/plugin` owns, because a plugin author's registration is typed by
 * it and `authorizer_registry.ts` must not be published: `24-layout.md`'s rule 9, through the `seam-types`
 * reason its row carries.
 */

/**
 * The authorizer-chain contract version: the shape of {@link TenantAuthorizerEntry}
 * and {@link AuthorizerDecision}. Bump as a MAJOR for a backward-incompatible
 * change. INDEPENDENT of `satelliteApi`, the facade `pluginApiVersion`, and the
 * published version (a host-pluggable security surface earns its own constant).
 */
export const AUTHORIZER_CONTRACT_VERSION = 1

/**
 * A typed authorize decision. `throw` is NOT part of the public contract: the
 * runner converts a thrown authorizer to a DENY internally (fail-closed), so an
 * author's bug fails safe without them ever modeling `throw` as a control-flow
 * channel. A deny may carry a `reason` for logs/audit; it is never surfaced to
 * the client (the middleware maps every deny to an opaque 403).
 */
export type AuthorizerDecision =
  | { readonly allow: true }
  | { readonly allow: false; readonly reason?: string }

/** The decision function a plugin author registers. */
export type TenantAuthorizer = (
  ctx: HttpContext,
  tenant: TenantModelContract
) => AuthorizerDecision | Promise<AuthorizerDecision>

/**
 * A registered authorizer. Discriminated by `kind` so the `definePlugin`
 * boot dispatcher can `switch` over sections exhaustively; all fields are
 * `readonly`. `name` is branded: minted via `authorizerName()`, which ran
 * `assertSafeIdentifier`, so a raw string cannot reach this slot.
 */
export interface TenantAuthorizerEntry {
  readonly kind: 'authorizer'
  readonly name: AuthorizerName
  readonly authorize: TenantAuthorizer
  /** Contract version this authorizer was built against (see {@link AUTHORIZER_CONTRACT_VERSION}). */
  readonly contractVersion?: number
  /** Ascending run order; ties break by registration order. Defaults to 0. */
  readonly order?: number
}
