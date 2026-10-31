import type { HttpRequest } from '@adonisjs/core/http'

/**
 * The resolver vocabulary, which `03-abi.md` section 3's `/types` row publishes from this entry.
 *
 * It left `src/identity/resolver_contract.ts` under `24-layout.md`'s rule 9: `.` and `/types` both
 * name these types in a published signature, while the module they were declared in publishes
 * nothing, since no consumer the demand census measured imports `SyncTenantResolver`.
 */

/**
 * Where a resolver takes the tenant identifier FROM, which is what makes it more
 * or less spoofable. The resolution-safety audit keys on it:
 *
 *   - `'host'`: from the request host (a subdomain or a custom domain). Spoofable
 *     via `X-Forwarded-Host` under a permissive proxy trust unless
 *     `resolver.expectedHostSuffix` bounds the accepted hosts.
 *   - `'client'`: from attacker-controllable request data (a header, a URL path
 *     segment, a query/body field). A swapped id is a cross-tenant IDOR unless an
 *     `authorizeTenantAccess` membership gate rejects the principal.
 *   - `'server'`: derived server-side from something the caller cannot forge (a
 *     verified session, a server-side lookup). Not directly attacker-controlled.
 *
 * FAIL-SAFE default: when a resolver omits `trust`, the audit treats it as
 * `'client'` (the riskiest class), so a custom resolver with no declared trust
 * still trips the IDOR membership-gate nudge/hard-fail. Opt out only by wiring
 * `authorizeTenantAccess`, setting `acknowledgeNoMembershipGate`, or declaring
 * `trust: 'server'` explicitly.
 */
export type ResolverTrust = 'host' | 'client' | 'server'

/**
 * Strategy contract every tenant resolver implements. A resolver inspects
 * the incoming HTTP request and returns either:
 *
 *   - the **tenant id** as a string (matched canonically),
 *   - a **`{ domain }` envelope** when the resolver pulled a custom
 *     domain or subdomain off the request, so the registry then asks the
 *     repository for the tenant by domain,
 *   - `undefined` when this resolver doesn't apply (so the registry can
 *     fall through to the next strategy).
 *
 * `resolve` may return a Promise (so a resolver can hit a cache or a remote
 * service), but a resolver that lives in the routing chain MUST also expose a
 * synchronous {@link TenantResolver.resolveSync}: the routing/attribution path
 * cannot await. See `SyncTenantResolver` for a base that implements both
 * from one synchronous method.
 */
export interface TenantResolver {
  readonly name: string
  /**
   * Contract version this resolver was built against (see
   * `RESOLVER_CONTRACT_VERSION`). Omitted on legacy resolvers. The
   * registry warns rather than fails when it is absent.
   */
  readonly contractVersion?: number
  /**
   * Trust classification (see {@link ResolverTrust}). Optional; when omitted the
   * resolution-safety audit treats the resolver as `'client'` (fail-safe).
   */
  readonly trust?: ResolverTrust
  resolve(request: HttpRequest): TenantResolveResult | Promise<TenantResolveResult>
  /**
   * Synchronous resolution for the routing/attribution path (the `TenantAdapter`,
   * rate-limit, and metrics all resolve without awaiting). A resolver that can
   * decide synchronously implements this, and `TenantResolverRegistry.resolveSync`
   * calls it directly, with no Promise sniffing. A resolver WITHOUT `resolveSync` is
   * async-only and cannot participate in synchronous routing; placing it in the
   * chain fails closed at `TenantResolverRegistry.setChain` (else
   * `request.tenant()` would resolve a tenant the sync path never sees, which is a
   * split-brain).
   */
  resolveSync?(request: HttpRequest): TenantResolveResult
}

/**
 * A positive resolution: either a tenant id or a `{ domain }` envelope. Absence
 * (a resolver that doesn't apply) is modelled separately as `undefined` in
 * {@link TenantResolveResult}, so the constructors below return a concrete hit
 * and only `miss()` is `undefined`.
 */
export type TenantHit = { type: 'id'; tenantId: string } | { type: 'domain'; domain: string }

/**
 * The outcome returned by a {@link TenantResolver}'s `resolve()` call against an
 * incoming HTTP request. It is either a positive {@link TenantHit} (a tenant id
 * or a `{ domain }` envelope) or `undefined` when the resolver does not apply,
 * letting the registry fall through to the next strategy in the chain.
 */
export type TenantResolveResult = TenantHit | undefined
