import { HttpContext } from '@adonisjs/core/http'
import type { HttpRequest } from '@adonisjs/core/http'
import assert from 'node:assert'
import IsthmusTenantMismatchException from '../exceptions/unpublished/isthmus_tenant_mismatch_exception.js'
import MissingTenantHeaderException from '../exceptions/missing_tenant_header_exception.js'
import { memoizedTenantId, resolveTenantId } from '../http/request_macros.js'
import { emitIsthmusEvent } from '../isthmus/audit.js'
import { isUuidV4 } from '../sdk/identifier.js'
import TenantScopeExpiredException from '../exceptions/tenant_scope_expired_exception.js'
import { isPastHorizon } from '../scope/horizon.js'
import type TenantResolverRegistry from './registry.js'
import { tokenizeTenantId } from '../sdk/tenant_token.js'
import { tenancy } from '../tenancy.js'

/**
 * The single authority for "which tenant is active right now?", shared by the
 * `TenantAdapter` (routing every model query) and any other synchronous caller.
 * It folds what used to be three private adapter methods plus a per-request memo
 * symbol into one place, and consults ONE cached value: the tenant that
 * `request.tenant()` resolved (`memoizedTenantId`, which covers async `domain`
 * resolution), falling back to the synchronous resolver chain.
 *
 * Resolution order for {@link currentId}:
 *   1. `tenancy.currentId()`, set by `tenancy.run(tenant, fn)` in queue jobs,
 *      scripts, custom commands;
 *   2. the HTTP request, via the chain-aware synchronous authority.
 *
 * The optional injected {@link TenantResolverRegistry} is the boot-seeded singleton
 * the provider passes; without one (a bare unit-test adapter) it delegates to the
 * module-level `resolveTenantId`, which builds the chain from config on demand. Both
 * reach the SAME chain the async `request.tenant()` uses, so a custom or domain-based
 * resolver routes model queries consistently.
 */
export default class TenantContextResolver {
  constructor(private readonly resolvers?: TenantResolverRegistry) {}

  /**
   * The active tenant id. `tenancy.run()` scope wins; otherwise the HTTP request.
   * Throws {@link MissingTenantHeaderException} when neither yields a valid UUID.
   *
   * With `{ seal: true }` (the ContextSeal, an Isthmus invariant): on the guarded
   * HTTP path BOTH sources are present, because the guard wraps `next()` in
   * `tenancy.runForRequest`, so the scope and the request resolve the same tenant and
   * this is a string compare. When they DISAGREE (code inside a tenant-resolving
   * request entered `tenancy.run(otherTenant)`, context confusion), fail closed
   * instead of silently routing under the scope's tenant. Jobs and commands have no
   * HttpContext, so the seal is inert there.
   */
  currentId(opts?: { seal?: boolean }): string {
    const fromTenancy = tenancy.currentId()
    if (fromTenancy) {
      // SCP-01, and it runs BEFORE the context seal on purpose. An expired scope is refused
      // whatever the request says about it, and a scope that is both expired and confused should
      // report the expiry: the seal compares two live answers, and one of them is no longer live.
      this.#assertWithinHorizon()
      if (opts?.seal) {
        const context = HttpContext.get()
        if (context) {
          const fromRequest = this.#comparandId(context.request)
          if (fromRequest && fromRequest !== fromTenancy) {
            // The broadcast event fans out to every subscribed plugin, so the
            // FOREIGN request id goes out only as a non-reversible correlation
            // token. The precise ids stay server-side, in the exception the host
            // catches (below) and the tenant-scoped audit log.
            emitIsthmusEvent('seal.tenant_context', {
              tenantId: fromTenancy,
              metadata: { requestResolvedId: tokenizeTenantId(fromRequest) },
            })
            throw new IsthmusTenantMismatchException(fromTenancy, fromRequest)
          }
        }
      }
      return fromTenancy
    }

    const context = HttpContext.get()
    if (!context) {
      throw new MissingTenantHeaderException()
    }
    const tenantId = this.#syncChainId(context.request)
    assert(tenantId && isUuidV4(tenantId), new MissingTenantHeaderException())
    return tenantId
  }

  /**
   * SCP-01's refusal, at the one site the invariant names: the per-query routing, the same function
   * the context seal fires in.
   *
   * IT IS PER QUERY AND NOT PER ENTRY, which is the whole size of what this bounds.
   * `AUDIT-2026-09-14.md` finding 5 settled it: a check at entry leaves a four-minute job writing
   * for four minutes after its tenant is suspended, because LIF-02 reads the disposition once. So
   * the boundary is the NEXT QUERY, and the horizon has to be short for that to mean anything.
   *
   * WHAT IT DOES NOT SEE is a raw `db.connection(name)`, which presents no scope to anyone.
   * `08-scope.md` section 6 carries that as the honest size of SCP-01, and
   * `06-isolation.md` section 7's decision 9 owns closing it. The spec records that route going
   * unrefused rather than asserting it away.
   */
  #assertWithinHorizon(): void {
    const scope = tenancy.currentScope()
    if (!scope) return
    const now = this.now()
    if (!isPastHorizon(scope, now)) return
    // Best-effort emission off the refusal path, per discipline rule 6, and on the seal plane
    // because `08-scope.md`'s Guard field puts it there: this is a boundary this package holds,
    // not a bad value a caller supplied.
    emitIsthmusEvent('seal.scope_horizon', {
      tenantId: scope.tenantId,
      metadata: { entry: scope.entry, overdueMs: now - scope.expiresAt },
    })
    throw new TenantScopeExpiredException({
      tenantId: scope.tenantId,
      entry: scope.entry,
      expiresAt: scope.expiresAt,
      now,
    })
  }

  /**
   * The clock, as one overridable method rather than a constructor option.
   *
   * The adapter constructs this resolver itself, so a constructor parameter would have to be
   * threaded through the adapter and the provider to be reachable from a spec. A protected method
   * is the seam the existing house pattern uses where the owner is not the caller
   * (`ConnectionLru`'s injectable `now` is the other half of the same pattern, where the owner IS
   * the caller).
   */
  protected now(): number {
    return Date.now()
  }

  /**
   * The HTTP side of the ContextSeal compare: the id the guard/macro already
   * resolved (`request.tenant()`, which covers async `domain` resolution), falling
   * back to the synchronous resolver chain. No per-request memo of its own: the
   * single cached value is `memoizedTenantId`; the sync chain is a pure, cheap
   * re-read, and a `null`/central result was never worth caching (the guard may
   * memoize the tenant later in the same request).
   */
  #comparandId(request: HttpRequest): string | undefined {
    return memoizedTenantId(request) ?? this.#syncChainId(request)
  }

  /**
   * Resolve a tenant id from the request through the SAME chain-aware authority
   * routing uses. A `domain` hit yields no synchronous id (it needs an async
   * repository lookup), so those flows must establish context via `request.tenant()`
   * first.
   */
  #syncChainId(request: HttpRequest): string | undefined {
    if (this.resolvers) {
      const result = this.resolvers.resolveSync(request)
      return result?.type === 'id' ? result.tenantId : undefined
    }
    return resolveTenantId(request)
  }
}
