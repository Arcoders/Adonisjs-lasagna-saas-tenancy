import { timingSafeEqual } from 'node:crypto'
import { getConfig } from '../config.js'
import CircuitOpenException from '../observability/circuit_open_exception.js'
import DependencyUnavailableException from '../exceptions/unpublished/dependency_unavailable_exception.js'
import TenantNotReadyException from '../exceptions/tenant_not_ready_exception.js'
import TenantSuspendedException from '../exceptions/tenant_suspended_exception.js'
import TenantAccessForbiddenException from '../exceptions/tenant_access_forbidden_exception.js'
import TenantMaintenanceException from '../exceptions/unpublished/tenant_maintenance_exception.js'
import CircuitBreakerService from '../observability/unpublished/circuit_breaker_service.js'
import AuthorizerRegistry from '../plugin/unpublished/authorizer_registry.js'
import { tenantLifecycleDisposition } from './unpublished/tenant_lifecycle_disposition.js'
import { HTTP_REFUSAL, REFUSED_BEFORE_AUTHORIZER } from './unpublished/http_refusal.js'
import { mapTenantQueryError } from '../http/request_macros.js'
import { tenancy } from '../tenancy.js'
import { memoizedScope } from '../http/request_macros.js'
import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * HTTP middleware that gates every tenant-scoped request. It skips configured
 * ignore paths, resolves the current tenant, and rejects suspended or deleted
 * tenants. It then runs the optional authorizeTenantAccess membership check
 * (403 on failure), refuses provisioning or failed tenants, and enforces
 * maintenance mode unless a constant-time-compared bypass token is presented.
 * It drives the circuit breaker with a connectivity probe so repeated tenant-DB
 * failures can trip it, mapping an open breaker to a circuit exception and a
 * still-closed probe failure to a 503. Finally it binds the tenant log context
 * and bootstrapper lifecycle while running the next handler, translating a
 * severed tenant backend into a clean dependency-unavailable error.
 */
export default class TenantGuardMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const { request } = ctx
    const path = request.url(false).split('?')[0]!
    const ignored = getConfig().ignorePaths.some((p) => path === p || path.startsWith(`${p}/`))
    if (ignored) return next()

    const tenant = await request.tenant()

    // The exhaustive lifecycle floor, LIF-01. The classifier says WHAT the tenant's state is and
    // `HTTP_REFUSAL` says what HTTP does about it: a permanent refusal is a 403 decided BEFORE the
    // authorizer and a retryable one is a 503 decided AFTER it, which the map carries as its `gate`
    // so neither this file nor the classifier has to know the ordering by heart. Both branches route
    // through the one classifier, so a new TenantStatus is a compile error until it is handled.
    const disposition = tenantLifecycleDisposition(tenant)
    if (
      disposition.kind === 'refuse' &&
      REFUSED_BEFORE_AUTHORIZER.includes(disposition.permanence)
    ) {
      throw HTTP_REFUSAL[disposition.permanence].exception()
    }

    // Membership + authorization chain (opt-in). The package routes by tenant id
    // and verifies the tenant exists and is active, but it never checks that the
    // authenticated caller belongs to this tenant; that is the host's job. Run it
    // before the operational checks below so a non-member is rejected with a 403
    // without probing the tenant's provisioning/maintenance/circuit state.
    // (Suspended and soft-deleted tenants are already rejected above by the
    // lifecycle floor, so their 403 is observable independently of this gate.)
    //
    // The AuthorizerRegistry runs config.authorizeTenantAccess FIRST, then every
    // registered plugin authorizer; ANY false-or-throw denies (fail-closed). A
    // plugin authorizer is ADDITIVE and does NOT satisfy the membership-gate
    // signal, which stays bound to config.authorizeTenantAccess. The registry is
    // resolved defensively so a stripped-down container without it falls back to
    // the config callback alone, byte-identical to the pre-seam behavior.
    const configAuthorizer = getConfig().authorizeTenantAccess
    // try/catch (not `.catch`): resolving the registry can throw SYNCHRONOUSLY
    // in an unbooted container (a Promise `.catch` would miss that), so guard the
    // whole resolve. A miss falls back to the config callback alone.
    let authorizerRegistry: AuthorizerRegistry | undefined
    try {
      authorizerRegistry = await app.container.make(AuthorizerRegistry)
    } catch {
      authorizerRegistry = undefined
    }
    if (authorizerRegistry) {
      // Per-authorizer response deadline: the configured knob, or the registry's
      // built-in default (AUTHORIZER_DEADLINE_MS) when unset (passing `undefined`
      // lets the default parameter apply).
      const deadlineMs = getConfig().plugins?.limits?.authorizerDeadlineMs
      const decision = await authorizerRegistry.authorizeAll(
        ctx,
        tenant,
        configAuthorizer,
        deadlineMs
      )
      if (!decision.allow) throw new TenantAccessForbiddenException()
    } else if (configAuthorizer && !(await configAuthorizer(ctx, tenant))) {
      throw new TenantAccessForbiddenException()
    }

    // The other half of the map: whatever HTTP decides after the authorizer. Written as the negation
    // of the gate above rather than as a second comparison against a permanence, so a permanence
    // moved from one gate to the other in `http_refusal.ts` cannot leave a tenant served here.
    if (disposition.kind === 'refuse') {
      throw HTTP_REFUSAL[disposition.permanence].exception()
    }

    if (tenant.isMaintenance && !this.#hasMaintenanceBypass(request)) {
      const cfg = getConfig().maintenance
      const exc = new TenantMaintenanceException()
      exc.retryAfterSeconds = cfg?.retryAfterSeconds ?? 600
      exc.tenantMessage = tenant.maintenanceMessage ?? cfg?.defaultMessage ?? null
      throw exc
    }

    // Drive the breaker, don't just read it: firing the connectivity probe
    // THROUGH the breaker is what lets repeated tenant-DB failures trip it
    // (a passive isOpen() read never accumulates failures, so the breaker could
    // never open). An already-OPEN breaker fast-fails here without probing.
    const cbService = await app.container.make(CircuitBreakerService)
    try {
      await cbService.run(tenant.id)
    } catch (err) {
      if (cbService.isOpen(tenant.id) || cbService.isOpenRejection(err)) {
        throw new CircuitOpenException()
      }
      // Probe failed while still CLOSED/HALF_OPEN (tenant DB unreachable but the
      // breaker has not tripped yet): a clean 503 rather than an opaque 500.
      throw new DependencyUnavailableException({
        dependency: 'postgres',
        operation: 'tenant.circuit_probe',
        tenantId: tenant.id,
      })
    }

    // Bind the tenant log context AND run the bootstrapper enter/leave
    // lifecycle for the request (a bare logCtx.run skipped bootstrappers on the
    // HTTP path, so a custom isolation bootstrapper silently no-opped here while
    // working in jobs). A tenant backend severed mid-handler (failover, admin
    // termination, crash) is mapped to a clean 503 instead of a raw Lucid 500;
    // Postgres has already rolled the aborted transaction back, so no partial
    // write survives. Ordinary handler errors pass straight through.
    try {
      // LIF-02. The scope the macro minted, not a second one. `request.tenant()` ran at the top of
      // this handler and memoized it, so a miss here is not a tenant in the wrong state but a
      // broken invariant in this file, and it fails closed rather than minting around the gap.
      const scope = memoizedScope(request)
      if (!scope) {
        throw new Error(
          'TenantGuardMiddleware: no active tenant scope for this request. ' +
            'request.tenant() mints it; this is a kernel defect rather than a host error.'
        )
      }
      return await tenancy.runForRequest(scope, request, () => next())
    } catch (err) {
      throw mapTenantQueryError(err, tenant.id)
    }
  }

  #hasMaintenanceBypass(request: HttpContext['request']): boolean {
    const cfg = getConfig().maintenance
    if (!cfg?.bypassToken) return false
    const headerName = cfg.bypassHeader ?? 'x-tenant-bypass-maintenance'
    const presented = request.header(headerName)
    if (typeof presented !== 'string') return false
    // Constant-time compare to keep the secret out of timing side channels.
    // The length-prefix check is necessary because timingSafeEqual throws
    // on length mismatch, but doing it explicitly still leaks length, which
    // is acceptable for a fixed-size operator-rotated token.
    const a = Buffer.from(presented)
    const b = Buffer.from(cfg.bypassToken)
    if (a.length !== b.length) return false
    return timingSafeEqual(a, b)
  }
}

export { TenantGuardMiddleware }
