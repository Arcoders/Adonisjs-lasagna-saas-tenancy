import { HttpContext } from '@adonisjs/core/http'
import type { HttpRequest } from '@adonisjs/core/http'
import assert from 'node:assert'
import IsthmusTenantMismatchException from '../exceptions/unpublished/isthmus_tenant_mismatch_exception.js'
import MissingTenantHeaderException from '../exceptions/missing_tenant_header_exception.js'
import PlatformEntryRefusedException from '../exceptions/platform_entry_refused_exception.js'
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
/**
 * SCP-01's horizon comparison, as a module function with one implementation and now three callers.
 *
 * WHY IT MOVED OUT OF THE CLASS. It was a method, so only a holder of the resolver could ask it, and
 * the adapter was the only such holder. Finding 10 of the round of 2026-11-05 measured what that
 * cost: Lucid reaches the engine on routes that never touch `modelConstructorClient`, so an instance
 * write through `$trx` and a `related(..).query()` both ran with no horizon comparison for the whole
 * life of the transaction. SCP-01's own mechanism field says the horizon is re-read on EVERY query
 * and names exactly two exceptions, neither of which is a relation read or an instance write, so
 * "per query" was false on two ORM routes in the write direction.
 *
 * It is one function and not a second comparison at each site, which is the property the method's
 * own comment claimed and which this keeps: the routes cannot disagree about what expired means.
 * `now` is a parameter so the resolver can keep passing its overridable clock while the statement
 * gate passes the real one.
 */
export function assertScopeWithinHorizon(now: number): void {
  const scope = tenancy.currentScope()
  if (!scope) return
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
      this.assertWithinHorizon()
      if (opts?.seal) {
        const context = HttpContext.get()
        if (context) {
          const fromRequest = this.#comparandId(context.request)
          // `!fromRequest` and not `=== undefined`, which is the exact inverse of the truthiness
          // test this branch was split out of: an empty string is not a tenant anybody resolved, and
          // reading it as "resolved none" is the fail-closed direction.
          if (!fromRequest) {
            // SCP-05 widened the seal HERE, and this branch did not exist before it: a request that
            // resolved no tenant used to route under the scope's tenant with nothing compared.
            this.#assertPlatformActor(fromTenancy)
          } else if (fromRequest !== fromTenancy) {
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
   * SCP-05's half of the context seal: a request that resolved NO tenant may open a tenant scope
   * only when its actor is a platform session.
   *
   * IT IS SECTION 7'S DECISION 8 AND IT HAS TWO HALVES, only one of which is new. A request that
   * resolved tenant X keeps today's seal, which is the compare beside this call and which refuses a
   * scope for any other tenant whatever its actor, so a platform session does not widen what a
   * tenant's own domain can reach. A request that resolved NO tenant, which is the admin's and every
   * central-domain request, is this branch, and before SCP-05 it was not a branch at all: the
   * compare only ran when the request had an id of its own, so an operator's console code entering a
   * tenant from the central domain produced a scope indistinguishable from the tenant's own work.
   * That is the one rule that stops an operator's reads and writes being recorded as the tenant's,
   * and it is why the refusal is here rather than in a middleware a host can leave out.
   *
   * ITS COST IS IN SCP-05'S ADDITIVE FIELD AND IT IS A REAL BEHAVIOUR CHANGE. A host that enters a
   * tenant from its central domain, a signup flow or a provider webhook, now does so through
   * `session.enterTenant` inside a ledgered system session. The alternative kept visible is to leave
   * such entries attributed to the tenant and rely on each satellite's own review, which is the
   * state the old admin is in and which the review measured: twelve handlers returning a tenant's
   * data or state with no record at all.
   *
   * THE ONE EDGE WORTH KNOWING, because a host can meet it and the message will not explain itself.
   * "Resolved no tenant" is read from the request AT THIS MOMENT, through the same authority routing
   * uses: the id `request.tenant()` memoized, or the synchronous resolver chain. A `domain` strategy
   * yields no synchronous id, so a host that opens `tenancy.run` inside a tenant-domain request
   * BEFORE calling `request.tenant()` is refused here. That is literally correct under the rule and
   * it is also the context-confusion class this whole seal exists for, so it is refused rather than
   * special-cased; the fix at such a site is to resolve the request's tenant first, which both
   * shipped middlewares already do.
   *
   * It is not a `tenancy.currentScope()` that can be absent. `currentId()` reads the scope's own
   * tenant id, so reaching this method at all means a scope is bound; the `undefined` branch is
   * fail-closed rather than reachable, and it refuses for the one state that would make it
   * reachable, which is a log context bound to something that is not a scope.
   */
  #assertPlatformActor(tenantId: string): void {
    const scope = tenancy.currentScope()
    if (scope && scope.actor.kind === 'platform') return

    emitIsthmusEvent('seal.tenant_context', {
      tenantId,
      metadata: { refusal: 'no-platform-actor', entry: scope?.entry ?? 'unknown' },
    })
    throw new PlatformEntryRefusedException({
      refusal: 'no-platform-actor',
      tenantId,
      detail:
        `This request resolved no tenant of its own, so the only authority under which it may ` +
        `reach one is a platform session, and this scope was opened with the tenant actor.`,
    })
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
  // PUBLIC SINCE 2026-11-05, AND THAT IS FINDING 10 OF THE ROUND OF 2026-11-04. It was `#private`,
  // so the only way to reach it was `currentId({ seal: true })`, and the adapter's explicit-client
  // branch returns ABOVE that call: every query inside a `scope.transaction` written the idiomatic
  // way ran with no horizon comparison for as long as the transaction lived, which is the whole of
  // the bound SCP-01 exists to state. `currentId` could not be the route for that branch either,
  // because a platform transaction has no tenant scope and `currentId` refuses with no tenant at all.
  // So the horizon comparison becomes callable on its own, and the adapter calls it on both routes.
  // One spelling, two call sites, which is the opposite of what a second comparison written at the
  // adapter would have been.
  assertWithinHorizon(): void {
    assertScopeWithinHorizon(this.now())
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
