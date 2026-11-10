import { createCache } from '../adapters/cache_bentocache.js'
import type { SharedCache, TenantCache } from '../contracts/cache.js'

/**
 * The cache a host imports, and the only published binding of CTR-02's cache contract.
 *
 * THIS FILE IS WHERE THE ONE REAL GOLDEN LEAK WAS. Before CTR-02 it exported
 * `buildCache(): BentoCache<{ cache: BentoStore }>` and `buildCacheStack(...)` with the same return
 * type, so `/observability`'s golden opened with `import { BentoCache } from 'bentocache'` and
 * `import { BentoStore } from 'bentocache'` and a consumer of either signature had a hard
 * dependency on the library. Those are the two `classOne` rows in `abi-foreign-types.json`, both
 * marked as rows this wave empties, and emptying them takes `classOneCeiling` from three to one with
 * `luxon::DateTime` the permanent remainder.
 *
 * THE NAMES ARE THE CROSSWALK'S. `04-crosswalk.md:121` lands `getCache` in `/observability`
 * unrenamed with three measured import sites across `reporting` and `sso`, and `:184` lands
 * `cacheFor` unrenamed with one, in `ai`. So both keep their spelling and both change their TYPE,
 * which is the cheapest break available: a consumer's import line does not move and its call does.
 *
 * WHAT WENT, and it is measured rather than chosen. `buildCache` and `buildCacheStack` appear in NO
 * crosswalk row, so they are published surface with no measured demand anywhere in the workspace sol
 * replaces, and the user's decision of 2026-09-22 withdraws that rather than carrying it.
 * `CacheStackOptions` and `CacheInstance` leave with them, having no other consumer, and
 * `CacheNamespace` is replaced by the `TenantCache` interface. The L1 budget that was
 * `buildCacheStack`'s one option is a constant in the adapter with its reason beside it.
 *
 * AND `getCache()` NO LONGER HANDS BACK SOMETHING YOU CAN NAMESPACE, which is stronger than CTR-09
 * predicted and is argued in the contract: that block expected
 * `getCache().namespace('tenant:' + id).get(key)` to survive as a one-liner caught by a scan rather
 * than by the compiler. `SharedCache` has no `namespace` method, so inside this package that line
 * does not compile at all, and the scan's remaining subject is the rest of the workspace.
 */
const cache = createCache()

/**
 * The process-wide cache. Shared across tenants, so a key here must not be tenant data.
 *
 * It is a function rather than a const to keep the call shape its three measured import sites
 * already have, `getCache()`, and because the configuration it builds from is read on first use:
 * a const evaluated at module load would read the config before a host had set it.
 */
export function getCache(): SharedCache {
  return cache.shared
}

/**
 * The cache for one tenant, with every key inside that tenant's namespace.
 *
 * The tenant id is validated inside the adapter through `assertSafeIdentifier`, so a crafted id can
 * never escape the prefix or interpolate Redis metacharacters, and the adapter is the only place in
 * the package that builds a tenant namespace, which is what CTR-09's scan holds.
 *
 * Its reads require a staleness mode, which is CTR-09's whole point and the break this lands:
 * `cacheFor(tenant).get(key)` becomes `cacheFor(tenant).read(key, 'local-first')`, and the answer is
 * a result object that tells a miss from a stored null.
 *
 * @example
 * ```ts
 *   const tenantCache = cacheFor(tenant)
 *   const found = await tenantCache.read<Settings>('settings', 'local-first')
 *   if (!found.hit) {
 *     const settings = await loadSettingsFromDb(tenant.id)
 *     await tenantCache.write('settings', settings, { ttlMs: 60_000 })
 *   }
 * ```
 */
export function cacheFor(tenant: { id: string } | string): TenantCache {
  return cache.cacheFor(tenant)
}
