import type { HttpRequest } from '@adonisjs/core/http'
import { isUuidV4 } from '../sdk/identifier.js'
import type {
  ResolverTrust,
  TenantHit,
  TenantResolver,
  TenantResolveResult,
} from '../types/resolver.js'

/**
 * The tenant-resolver contract version: the shape of {@link TenantResolver}. A
 * custom resolver declares the version it was built against via
 * `contractVersion`; {@link TenantResolverRegistry} compares it to this constant
 * so a resolver compiled for a newer core fails loudly at registration. Bump as
 * a MAJOR for a backward-incompatible change. INDEPENDENT of the satellite ABI
 * and the published version.
 *
 * v2 (current): added the optional {@link TenantResolver.trust} classification
 * (drives the resolution-safety audit) and the optional
 * {@link TenantResolver.resolveSync} synchronous entry point (the routing chain
 * requires it; see {@link TenantResolverRegistry.setChain}). Both are optional,
 * so a v1 resolver still registers; a v1 resolver placed in the routing chain
 * without `resolveSync`, however, now fails closed at `setChain`.
 */
export const RESOLVER_CONTRACT_VERSION = 2

/**
 * Convenience factory helpers that build the discriminated-union result a
 * tenant resolver returns, so implementations never spell the shape by hand.
 * Exposes `id(tenantId)` for a matched tenant id, `domain(domain)` for a
 * custom-domain envelope the registry resolves via the repository, and
 * `miss()` returning `undefined` when the resolver does not apply.
 */
export const ResolverHit = {
  id(tenantId: string): TenantHit {
    // A UUID is case-insensitive, so `ABC…` and `abc…` name the SAME tenant.
    // Canonicalize to lowercase here, at the one place every resolver mints an
    // id hit, so a mixed-case identifier collapses onto ONE resolution-cache
    // entry, ONE rate-limit bucket, and ONE metrics row instead of forging a
    // parallel set. Gated on `isUuidV4` so an opaque non-UUID id from a custom
    // resolver (which may be case-significant) passes through untouched.
    return { type: 'id', tenantId: isUuidV4(tenantId) ? tenantId.toLowerCase() : tenantId }
  },
  domain(domain: string): TenantHit {
    return { type: 'domain', domain }
  },
  miss(): undefined {
    return undefined
  },
}

/**
 * Base for a purely SYNCHRONOUS tenant resolver: implement the single
 * {@link SyncTenantResolver.resolveSync} method plus `name` and `trust`, and the
 * base supplies both the current `contractVersion` and an async-compatible
 * `resolve` that just forwards to `resolveSync`. This is what every built-in
 * extends, and the recommended base for a host's own synchronous resolver, so a
 * routing-chain resolver satisfies the `resolveSync` requirement by construction.
 */
export abstract class SyncTenantResolver implements TenantResolver {
  abstract readonly name: string
  abstract readonly trust: ResolverTrust
  readonly contractVersion: number = RESOLVER_CONTRACT_VERSION
  abstract resolveSync(request: HttpRequest): TenantResolveResult
  resolve(request: HttpRequest): TenantResolveResult {
    return this.resolveSync(request)
  }
}
