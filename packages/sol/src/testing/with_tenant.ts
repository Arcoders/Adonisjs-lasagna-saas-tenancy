import type { HttpRequest } from '@adonisjs/core/http'
import type { TenantModelContract } from '../types/contracts.js'
import { __setMemoizedTenant } from '../http/request_macros.js'
import { tenancy } from '../tenancy.js'
import { OPERATIONAL_ADMITS } from '../scope/active_tenant_scope.js'
import type { ScopeAdmissionSet, ScopeEntryKind } from '../types/scope.js'

/**
 * Seed the per-request tenant memo so `await request.tenant()` returns the
 * provided tenant without going through the resolver or hitting the
 * repository. Use this in tests to skip tenant resolution.
 */
export function setRequestTenant(request: HttpRequest, tenant: TenantModelContract): void {
  __setMemoizedTenant(request, tenant)
}

/**
 * Run `fn` inside an active tenant context, a test-time convenience over
 * `tenancy.run(tenant, fn)`. The bootstrapper registry enters before `fn`
 * and leaves after it (even on throw), and `tenancy.currentId()` reflects
 * the tenant for the duration, so tenant-scoped models and helpers behave
 * exactly as they would under the HTTP guard.
 */
export function withTenant<T>(
  tenant: TenantModelContract,
  fn: () => T | Promise<T>,
  options: { accepts?: ScopeAdmissionSet; entry?: ScopeEntryKind } = {}
): Promise<T> {
  return tenancy.run(
    tenant,
    {
      entry: options.entry ?? 'command',
      // The wide set is the right default HERE and nowhere else. A test fixture is routinely a
      // tenant in a deliberately refused state, and a helper that refused it would make the
      // suspended-tenant tests this package needs unwritable. A test that wants to SEE LIF-02's
      // refusal calls `tenancy.run` directly with its own set, which is what the specs do.
      accepts: options.accepts ?? OPERATIONAL_ADMITS,
    },
    fn
  )
}
