import type { BootstrapperContext, TenantBootstrapper } from '../types/bootstrapper.js'
import { cacheFor } from '../observability/cache.js'
import { tenancy } from '../tenancy.js'
import type { TenantCache } from '../contracts/cache.js'

/**
 * The cache bootstrapper, rewritten onto CTR-02's contract.
 *
 * TWO THINGS LEFT THIS FILE AND THE FIRST WAS A DEFECT. It declared
 * `CACHE_NAMESPACE_PREFIX = 'tenant_'` and namespaced on it, while `cacheFor` namespaced on
 * `tenant:`. Both are the tenant-scoped cache for the same tenant and they did not share a
 * namespace, so a value written through `cacheFor` was invisible to `tenantCache()` and back, and
 * every tenant quietly had two caches. There is one prefix now, `TENANT_CACHE_PREFIX` in
 * `contracts/cache.ts`, applied in the adapter and nowhere else, which is what CTR-09's scan holds.
 * Neither prefix was published and no golden carried either, so what the unification costs is that
 * entries cached under `tenant_` on a running host are not read after an upgrade, which for a cache
 * is a miss.
 *
 * THE SECOND WAS `getCache().namespace(name)`, in three places here: the factory default, the test
 * seam's restore arm, and the derived `CacheNamespace` type. That expression is CTR-09's named
 * residue and it no longer compiles, because `SharedCache` has no `namespace` method. What replaces
 * the factory seam is nothing at all: the seam existed so a unit test could avoid opening a real
 * Redis connection, and MEASURED on 2026-11-10 no test under `tests/` called
 * `__setNamespaceFactoryForTests` or `createCacheBootstrapper`. The adapter's own `loadLibrary` seam
 * is the replacement and a better one, since it substitutes the whole library rather than one
 * expression, so the seam and its restore arm are withdrawn rather than translated. The only
 * in-tree consumer of this module is `boot/tenancy_context_wiring.ts`, which registers the default
 * singleton.
 */

/**
 * Build a `TenantBootstrapper` that prepares a per-tenant cache handle for the active
 * `tenancy.run()` scope.
 *
 * The `enter` hook materialises the handle eagerly, so a broken cache surfaces at scope entry
 * rather than deep inside user code on the first read. The handle itself is discarded and
 * {@link tenantCache} re-derives it on demand from `tenancy.currentId()`, which is what keeps a
 * namespace from leaking between scopes. Validation of the tenant id happens inside the adapter,
 * which is the only place a namespace is built, so it cannot be skipped by a caller that reaches
 * `cacheFor` another way.
 */
export function createCacheBootstrapper(): TenantBootstrapper {
  return {
    name: 'cache',
    enter(ctx: BootstrapperContext) {
      // Materialise once so a malformed id fails at the boundary. `cacheFor` asserts the id is a
      // safe identifier before it builds the prefix, which is the guard this hook used to apply
      // itself and now shares with every other entrant.
      cacheFor(ctx.tenant.id)
    },
  }
}

/**
 * Default `TenantBootstrapper` named `cache`, registered by the provider unless a host has its own.
 */
const cacheBootstrapper = createCacheBootstrapper()

export default cacheBootstrapper

/**
 * The cache bound to the active `tenancy.run()` scope.
 *
 * Throws outside a scope, because there is no tenant to namespace on and answering with the process
 * cache would hand a caller that asked for one tenant's cache a store shared by all of them. Use
 * `getCache()` for non-tenant access, which is a different type for that reason.
 */
export function tenantCache(): TenantCache {
  const id = tenancy.currentId()
  if (!id) {
    throw new Error(
      'tenantCache() called outside a tenancy.run() scope. Wrap your code in tenancy.run(tenant, fn) or use getCache() for non-tenant cache access.'
    )
  }
  return cacheFor(id)
}
