import type { HttpContext } from '@adonisjs/core/http'
import type { AuthorizerName } from '../sdk/brands.js'
import type { TenantModelContract } from '../types/contracts.js'
import type { PluginCapabilities } from '../types/plugin_capabilities.js'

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

/**
 * The decision function a plugin author registers.
 *
 * PLT-01'S THIRD PARAMETER IS WHAT FORCES THE INVOKER, AND IT DOES NOT FORCE THE AUTHOR. Calling a
 * two-parameter entry with three arguments is TS2554, so the closure in `authorizer_registry.ts`
 * cannot invoke without minting; a two-parameter body `(_ctx, _tenant) => ({ allow: true })` stays
 * assignable to this type under TypeScript's arity rule and builds a real entry through the
 * `authorizer()` builder. That asymmetry was compiled by step 0c of the audit on 2026-09-15 and is
 * recorded in PLT-01's mechanism: an author who ignores `caps` compiles and holds an object that can
 * do nothing, which is the fail posture rather than a compile error. The one spelling that would
 * bind the author too, a verdict brand only `caps.allow()` and `caps.deny()` can mint, is
 * `10-platform.md` section 7 decision 4's option not taken.
 */
export type TenantAuthorizer = (
  ctx: HttpContext,
  tenant: TenantModelContract,
  caps: PluginCapabilities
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
