/**
 * CTR-02's cache contract and CTR-09's staleness vocabulary, and it imports NOTHING.
 *
 * THE CACHE IS THE ONLY ONE OF THE THREE LIBRARIES THAT ACTUALLY REACHED A GOLDEN, which is why
 * this contract is the one with a measurable before and after. `/observability` published
 * `buildCache(): BentoCache<{ cache: BentoStore }>` and `buildCacheStack(): BentoCache<...>`, so
 * `bentocache::BentoCache` and `bentocache::BentoStore` are the two `classOne` rows in
 * `packages/sol/abi-foreign-types.json`, each marked as a row this wave empties. A consumer of that
 * signature had a hard dependency on bentocache, and a third party's GENERIC was frozen as sol's
 * specification: `BentoCache<{ cache: BentoStore }>` names the library's store type inside a type
 * argument, so even the store layout was part of the published surface. Emptying those two rows
 * takes `classOneCeiling` from three to one, and the one that remains is `luxon::DateTime`, which
 * CTR-03 and `03-abi.md` section 7 both keep as permanent.
 *
 * WHAT IS WITHDRAWN RATHER THAN TRANSLATED, on the measurement the user's decision of 2026-09-22
 * asks for. `buildCache` and `buildCacheStack` are both published today and NEITHER appears in
 * `CROSSWALK.md`, which measures import sites across the workspace sol replaces: it lands `getCache`
 * with three sites and `cacheFor` with one, and lists no row for either builder. So they are
 * published surface with no measured demand and they go, the same way the tracer's three annotation
 * helpers went in item 1. `CacheStackOptions` and `CacheInstance` go with them, having no consumer
 * once the builders leave, and `CacheNamespace` is replaced by {@link TenantCache}.
 *
 * THERE WERE TWO TENANT PREFIXES AND NOW THERE IS ONE, which is a defect this contract closes
 * rather than a rename. `cacheFor` namespaced on `tenant:<id>` and `tenantCache()`, through
 * `CACHE_NAMESPACE_PREFIX` in `scope/cache_bootstrapper.ts`, namespaced on `tenant_<id>`. Both are
 * tenant-scoped caches for the same tenant and they did not share a namespace, so a value written
 * through one was invisible to the other and each tenant quietly had two caches. {@link TENANT_CACHE_PREFIX}
 * is the single answer and it is `tenant:`, which is the spelling CTR-09's own block quotes and the
 * one belonging to `cacheFor`, the call this invariant is about. Nothing is published from the
 * bootstrapper and no golden carried either prefix, so the cost is that entries cached under
 * `tenant_` on a running host are not read after an upgrade, which for a cache is a miss and not a
 * loss.
 */

/**
 * The namespace prefix for every tenant-scoped cache entry, and the only one.
 *
 * It lives in the contract rather than beside an implementation because CTR-09's scan has to be
 * able to say "a tenant-prefixed namespace built outside the adapter is a violation", and a rule
 * like that needs one spelling to point at.
 */
export const TENANT_CACHE_PREFIX = 'tenant:'

/**
 * The staleness a tenant-scoped read is willing to accept, closed so no read can leave it unstated.
 *
 * ONE MEMBER TODAY, AND THE MISSING ONE IS A COMMITMENT RATHER THAN AN OVERSIGHT. CTR-09 describes
 * two modes, `local-first` and `shared-only`, and its own guard field records the decision that
 * governs the second: "`shared-only` lands in the wave that lands a consumer that enters it, it
 * carries no `@publishedFor` tag, and if no consumer enters it the mode is deleted rather than
 * tagged". Sol has no reader of its own that needs it. The one entrant the ledger names is the
 * `AiIdempotencyStore` literal in the AI satellite, which this repository has not carried yet, so
 * the mode is NOT here. Landing it now would be the eleventh way a guard goes inert: a published
 * mode, a stack built to serve it, and nobody on earth entering it, with a tag to keep it alive.
 *
 * A one-member union still does the invariant's work, which is the part worth understanding. The
 * argument is required and has no default, so a read cannot inherit a staleness nobody chose, and
 * the adapter's catalogue is a `Record` over this array, so adding `shared-only` fails to compile
 * until a reader for it exists. That is what makes the second mode additive rather than a rewrite.
 */
export const CACHE_READ_MODES = ['local-first'] as const

/** The staleness a read accepts. A caller cannot invent one, which is what closes the vocabulary. */
export type CacheReadMode = (typeof CACHE_READ_MODES)[number]

/**
 * What a tenant-scoped read answers, and the reason it is an object.
 *
 * `T | undefined` cannot tell a MISS from a stored `null` or a stored `undefined`, so a caller that
 * cached "this user has no profile" reads it back as "nothing is cached" and recomputes it for ever,
 * and a caller that caches a negative lookup to protect a slow query gets no protection at all.
 * That is `01-diagnosis.md`'s R6 shape, an absence folded into a real answer, and CTR-09's fourth
 * mechanism is this object. A discriminated union rather than `{ hit, value? }` so the compiler
 * refuses to read `value` until `hit` has been checked.
 */
export type CacheReadResult<T> = { readonly hit: true; readonly value: T } | { readonly hit: false }

/** What a caller may say about a write. */
export interface CacheWriteOptions {
  /** Time to live in milliseconds. Absent means the store's configured default. */
  ttlMs?: number
}

/**
 * A tenant's cache, as handed back by `cacheFor`.
 *
 * Every key reaching it is already inside that tenant's namespace, which is what makes an accidental
 * cross-tenant read unspellable here: the handle has no way to address another tenant's prefix and
 * the prefix is applied by the adapter from a validated id.
 */
export interface TenantCache {
  /**
   * Read one key, stating the staleness accepted.
   *
   * The mode is required and the answer separates a miss from a stored null, which are CTR-09's
   * first and fourth mechanisms. The mode sits HERE, on the read, rather than on `cacheFor`, and
   * that is a divergence from CTR-09's mechanism paragraph worth naming: that paragraph says "every
   * existing call site of `cacheFor` fails to typecheck on arity". Measured first: `cacheFor` has no
   * caller at all inside sol, and the one caller any census here measures, the AI satellite's
   * `AiIdempotencyStore`, calls `cacheFor(tenantId).get` and `.set`. So the arity break lands on
   * `.get`, which is the READ, and putting the mode on the handle instead would have let one handle
   * serve many reads under a staleness chosen once somewhere else, which is the thing the required
   * argument exists to prevent.
   */
  read<T>(key: string, mode: CacheReadMode): Promise<CacheReadResult<T>>

  /** Write one key. */
  write<T>(key: string, value: T, options?: CacheWriteOptions): Promise<void>

  /** Drop one key. Resolves whether or not it was there. */
  forget(key: string): Promise<void>

  /** Drop every key in this tenant's namespace. */
  clear(): Promise<void>
}

/**
 * The process-wide cache, which is NOT tenant-scoped and cannot be made so.
 *
 * It deliberately has no `namespace` method, and that is stronger than CTR-09 predicted. That block
 * says the residue it cannot close is `getCache().namespace('tenant:' + id).get(key)` remaining one
 * line, caught "by the scan rather than by the compiler". With no such method on the published type
 * that line does not compile anywhere inside this package, so within sol the compiler does close it
 * and the scan's subject is the rest of the workspace, where a satellite may still carry the old
 * spelling against the old surface. A door that can be shut is worth shutting even when the
 * document that named it expected it to stay open.
 */
export interface SharedCache {
  /** Read one process-wide key. Shared across tenants, so the key must not be tenant data. */
  read<T>(key: string): Promise<CacheReadResult<T>>

  /** Write one process-wide key. */
  write<T>(key: string, value: T, options?: CacheWriteOptions): Promise<void>

  /** Drop one process-wide key. */
  forget(key: string): Promise<void>
}
