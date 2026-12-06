// The `HttpRequest` augmentation lives in `../http_augmentations.ts`. This module imports it with no
// clause because `/plugin` reaches `request.tenant()` through this module's declarations and not through
// `.`, and without the import a program importing only `/plugin` loses the member.
import '../http_augmentations.js'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import type {
  TenantRepositoryContract,
  TenantModelContract,
  TenantMetadata,
} from '../types/contracts.js'
import MissingTenantHeaderException from '../exceptions/missing_tenant_header_exception.js'
import TenantNotFoundException from '../exceptions/tenant_not_found_exception.js'
import RequestMacroCollisionException from '../plugin/request_macro_collision_exception.js'
import { macroName } from '../sdk/brands.js'
import type { PluginName } from '../sdk/brands.js'
import { executeExtension } from '../sdk/execute_extension.js'
import type { TenantRequestMacroSpec } from '../plugin/request_macro.js'
import TenantSuspendedException from '../exceptions/tenant_suspended_exception.js'
import { tenantLifecycleDisposition } from '../middleware/unpublished/tenant_lifecycle_disposition.js'
import { HTTP_REFUSAL, REFUSED_BEFORE_AUTHORIZER } from '../middleware/unpublished/http_refusal.js'
import DependencyUnavailableException from '../exceptions/unpublished/dependency_unavailable_exception.js'
import { getConfig } from '../config.js'
import type { ResolvedResolverCacheConfig } from '../types/config.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import {
  admitTenantScope,
  HTTP_FLOOR_ADMITS,
  OPERATIONAL_ADMITS,
} from '../scope/active_tenant_scope.js'
import type { ActiveTenantScope } from '../types/scope.js'
import { tracer } from '../observability/tracer.js'
import { isDependencyOutageError } from '../observability/dependency_outage.js'
import { isUuidV4 } from '../sdk/identifier.js'
import { buildResolverRegistry } from '../identity/resolver_chain.js'
import TenantResolverRegistry from '../identity/registry.js'
import TenantResolutionCache from '../identity/tenant_resolution_cache.js'
import type { TenantResolveResult } from '../types/resolver.js'
import { HttpRequest } from '@adonisjs/core/http'
import app from '@adonisjs/core/services/app'
import assert from 'node:assert'

/**
 * Cached registry handle. The provider seeds the registry at boot, so a cache
 * miss here means we're being called before boot finished; the resolution
 * helpers then build a registry on demand from the current config (via
 * {@link buildResolverRegistry}), so there is one resolution authority (the
 * chain) and never a divergent legacy switch.
 */
let cachedResolverRegistry: TenantResolverRegistry | undefined

async function getResolverRegistry(): Promise<TenantResolverRegistry | undefined> {
  if (cachedResolverRegistry) return cachedResolverRegistry
  try {
    cachedResolverRegistry = await app.container.make(TenantResolverRegistry)
    return cachedResolverRegistry
  } catch {
    return undefined
  }
}

export function __resetResolverRegistryCacheForTests(): void {
  cachedResolverRegistry = undefined
}

/**
 * Seed the resolver registry into the module cache at boot, the same way the
 * provider seeds `TenantResolutionCache` / `TenantLogContext`. This gives
 * {@link resolveTenantId} a GUARANTEED synchronous hit on the very first request,
 * so rate-limit and metrics attribute by the same chain routing serves, never a
 * config rebuild on the hot path.
 */
export function setResolverRegistry(registry: TenantResolverRegistry | undefined): void {
  cachedResolverRegistry = registry
}

/**
 * Cached handle to the per-process tenant-resolution cache singleton. Resolved
 * lazily (a miss before boot just disables caching and falls through to the DB).
 */
let cachedResolutionCache: TenantResolutionCache | undefined

async function getResolutionCache(): Promise<TenantResolutionCache | undefined> {
  if (cachedResolutionCache) return cachedResolutionCache
  try {
    cachedResolutionCache = await app.container.make(TenantResolutionCache)
    return cachedResolutionCache
  } catch {
    return undefined
  }
}

export function __resetResolutionCacheRefForTests(): void {
  cachedResolutionCache = undefined
}

/**
 * Test-only: inject a resolution cache directly, skipping the container, so the
 * caching hot path can be exercised in a unit test without booting the app.
 */
export function __setResolutionCacheForTests(cache: TenantResolutionCache | undefined): void {
  cachedResolutionCache = cache
}

/**
 * Load a tenant by id, served from the per-process resolution cache when
 * `config.resolver.cache.enabled`.
 *
 * When the cache is disabled (or unavailable before boot), this falls straight
 * through to `repo.findById(id, includeDeleted)` honouring the caller's
 * `includeDeleted`, so the cache-off path is byte-for-byte the legacy behaviour
 * (the guard passes `true`, the universal middleware passes `false`).
 *
 * When the cache IS enabled, a single entry per tenant is shared across call
 * sites, so the backing fetch always uses `includeDeleted=true` (the superset):
 * the guard inspects `isDeleted` itself, and the universal middleware likewise
 * degrades a soft-deleted tenant to `null` via its own `isDeleted` check. That
 * one cached entry is the whole point of the optimization.
 */
export async function findTenantByIdCached(
  repo: TenantRepositoryContract,
  id: string,
  includeDeleted: boolean = true
): Promise<TenantModelContract | null> {
  let cacheCfg: ResolvedResolverCacheConfig | undefined
  try {
    cacheCfg = getConfig().resolver?.cache
  } catch {
    cacheCfg = undefined
  }
  if (!cacheCfg?.enabled) return repo.findById(id, includeDeleted)

  const cache = await getResolutionCache()
  if (!cache) return repo.findById(id, includeDeleted)

  const hit = cache.get(id)
  if (hit) return hit

  const tenant = await findThenCache(repo, id, cache, cacheCfg)
  return tenant
}

async function findThenCache(
  repo: TenantRepositoryContract,
  id: string,
  cache: TenantResolutionCache,
  cacheCfg: Pick<ResolvedResolverCacheConfig, 'ttlMs' | 'maxEntries'>
): Promise<TenantModelContract | null> {
  const tenant = await repo.findById(id, true)
  if (tenant) {
    cache.set(id, tenant, cacheCfg.ttlMs, cacheCfg.maxEntries)
  }
  return tenant
}

/**
 * Prime the resolution cache with a tenant the caller already loaded by another
 * key (e.g. the custom-domain middleware, which resolves by `findByDomain` and
 * then rewrites the request to the tenant id). Without this, the guard's
 * subsequent by-id lookup would miss the cache on the first request and hit the
 * DB a second time for the same tenant. No-op when the cache is disabled.
 */
export async function primeResolvedTenant(tenant: TenantModelContract): Promise<void> {
  let cacheCfg: ResolvedResolverCacheConfig | undefined
  try {
    cacheCfg = getConfig().resolver?.cache
  } catch {
    return
  }
  if (!cacheCfg?.enabled) return
  const cache = await getResolutionCache()
  cache?.set(tenant.id, tenant, cacheCfg.ttlMs, cacheCfg.maxEntries)
}

/**
 * The active resolver registry for the SYNCHRONOUS resolution path: the one the
 * provider seeded at boot ({@link setResolverRegistry}), or (before boot and in
 * unit tests that never boot) one built on demand from the current config so a
 * solitary `resolverStrategy` still resolves through the real chain. There is no
 * separate legacy switch to fall to any more: resolution has ONE authority (the
 * chain), and the host-allowlist / UUID-border math lives in the resolvers alone.
 */
function syncResolverRegistry(): TenantResolverRegistry {
  return cachedResolverRegistry ?? buildResolverRegistry(getConfig())
}

/**
 * Returns the tenant id as a string, OR a `{ domain }` envelope, OR `undefined`.
 * Used by the `request.tenant()` macro. Async because resolvers may go async; the
 * synchronous call sites (`TenantAdapter`, rate-limit, metrics) use the sync twin
 * {@link resolveTenantId}. Both walk the same registry chain, so a `domain`
 * envelope (which needs an async repository lookup) is the only thing the sync
 * path cannot see.
 */
export async function resolveTenant(request: HttpRequest): Promise<TenantResolveResult> {
  const registry = (await getResolverRegistry()) ?? buildResolverRegistry(getConfig())
  return registry.resolve(request)
}

/**
 * THE tenant-id resolver: one chain-aware authority the adapter routes by,
 * `request.tenant()` resolves through (its sync half), and rate-limit / metrics
 * attribute by, so a `resolverChain` deployment attributes to the tenant routing
 * actually serves, rather than whatever a chain-blind switch would pick. Walks the
 * registry chain synchronously; a `domain` hit yields no sync id (it needs an
 * async repository lookup) and degrades to `undefined`.
 *
 * Every id it returns has already passed the UUID border in the resolvers (a
 * non-UUID header/subdomain/path value never becomes an attribution key) and is
 * lowercase-canonical, so the sync attribution decision and the routed connection
 * agree on exactly one id.
 *
 * THIS DOCBLOCK USED TO SAY IT WAS "exposed on the root barrel as the package's
 * single helper from request to tenant id", AND THAT WAS FALSE for as long as it
 * was written: no line of `src/index.ts` reaches this module and no golden
 * declared the name, so every importer was inside sol. `tenancy.ts` declares the
 * published helper and delegates here, because `.` owns `src` non-recursively and
 * a bare re-export from `src/http/` is the side door ABI-08 refuses. What is
 * published is that declaration; this is the implementation it calls.
 */
export function resolveTenantId(request: HttpRequest): string | undefined {
  const result = syncResolverRegistry().resolveSync(request)
  return result?.type === 'id' ? result.tenantId : undefined
}

const TENANT_MEMO_KEY = Symbol('resolved_tenant')

/**
 * LIF-02's scope for this request, memoized beside the tenant.
 *
 * The request path mints ONCE and `tenancy.runForRequest` is handed what was minted here, because
 * two mints for one request are two admissions and two attributions for the same work, which is
 * `08-scope.md` section 4's rule rather than an optimisation.
 *
 * IT IS A `WeakMap` AND NOT A SYMBOL PROPERTY, unlike the tenant memo above it, and the reason is
 * LIF-02's own scan. A symbol property has to be read back off a request typed `any`, so the read
 * needs `as ActiveTenantScope` to be useful, and that is a second cast to the brand in a second file:
 * the scan that holds the mint counts exactly those, and a cast reading from an `any` really can
 * launder a forged object into the brand. A `WeakMap` is typed at both ends, needs no cast at all,
 * and releases with the request.
 */
const SCOPE_MEMO = new WeakMap<HttpRequest, ActiveTenantScope>()

/**
 * The scope minted for this request, or `undefined` when no tenant resolved. Read by
 * `TenantGuardMiddleware`, which hands it to `tenancy.runForRequest`. Not published: `src/http/`
 * belongs to no entry.
 */
export function memoizedScope(request: HttpRequest): ActiveTenantScope | undefined {
  return SCOPE_MEMO.get(request)
}

/**
 * Internal helper to seed the tenant memo on a request without going through
 * the resolver. Consumed by `@adonisjs-lasagna/saas-tenancy/testing`.
 */
export function __setMemoizedTenant(request: HttpRequest, tenant: TenantModelContract): void {
  ;(request as any)[TENANT_MEMO_KEY] = tenant
}

/**
 * Internal read seam for the Isthmus ContextSeal: the canonical id of the
 * tenant this request has already resolved (via `request.tenant()` / the
 * guard), if any. Covers async `domain` resolution, which the synchronous
 * resolver chain cannot see.
 */
export function memoizedTenantId(request: HttpRequest): string | undefined {
  const tenant = (request as any)[TENANT_MEMO_KEY] as TenantModelContract | undefined
  return tenant?.id
}

/**
 * Build a 503 for a tenant-backend outage, preserving the original error as
 * `cause` for logs. Used when the tenant registry (central DB) or the tenant's
 * own connection is unreachable: a raw 500 from Lucid is opaque and reads as
 * non-retryable, so we map it to a clean, retry-able 503 instead. Exported for
 * the universal middleware, which applies the same policy.
 */
export function dependencyUnavailable(
  operation: string,
  cause: unknown,
  tenantId?: string
): DependencyUnavailableException {
  const exc = new DependencyUnavailableException({ dependency: 'postgres', operation, tenantId })
  ;(exc as any).cause = cause
  return exc
}

/**
 * True when an error already carries a decided HTTP status (an AdonisJS
 * exception with a numeric `.status`). The tenant lookup/connect catch sites
 * use this to pass such errors through untouched and wrap everything else as a
 * 503. The fail-closed-vs-pass-through contract lives here so a `statusCode`
 * vs `status` typo can't drift across the four call sites that depend on it.
 */
export function hasDecidedHttpStatus(err: unknown): err is { status: number } {
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { status?: unknown }).status === 'number'
  )
}

/**
 * Map an error raised during the tenant resolve/connect phase (registry lookup,
 * circuit probe, driver connect) to the fail-closed response. A dependency
 * outage maps to a retry-able 503 EVEN IF it carries an HTTP status. Lucid tags
 * an unregistered-connection error (`E_UNMANAGED_DB_CONNECTION`, raised when a
 * tenant's pool was never established) with a 500, but it is a transient
 * connection-infrastructure failure, not a permanent decision. Any OTHER decided
 * status is respected (the hard-cap 503, a 500-class `IsolationConfig` misconfig
 * that is genuinely permanent). Everything else defaults to a 503. Returns the
 * exception to throw; the caller throws it so the control flow stays explicit.
 */
export function mapTenantConnectError(operation: string, err: unknown, tenantId?: string): unknown {
  if (isDependencyOutageError(err)) return dependencyUnavailable(operation, err, tenantId)
  if (hasDecidedHttpStatus(err)) return err
  return dependencyUnavailable(operation, err, tenantId)
}

/**
 * Map an error raised while a tenant request was running its handler (the
 * query phase, after connect succeeded). A backend severed mid-flight (a
 * failover, an admin `pg_terminate_backend`, a crash) otherwise bubbles a raw
 * Lucid 500 that reads as non-retryable, even though Postgres has already rolled
 * the transaction back. An outage maps to a clean, retry-able 503 even if it
 * carries a status; everything else (an ordinary constraint violation, an
 * application error, a deliberate 4xx) passes straight through so the host's
 * exception handler still owns it. The connect-phase analogue is
 * {@link mapTenantConnectError}.
 */
export function mapTenantQueryError(err: unknown, tenantId?: string): unknown {
  if (isDependencyOutageError(err)) return dependencyUnavailable('tenant.query', err, tenantId)
  return err
}

;(HttpRequest as any).macro(
  'tenant',
  async function (this: HttpRequest, options?: { allowInactive?: boolean }) {
    const memoized = (this as any)[TENANT_MEMO_KEY] as TenantModelContract | undefined
    if (memoized) {
      // Re-check on every read: an earlier `allowInactive: true` call must not
      // leak an inactive tenant into a later strict call through the memo.
      assertTenantActive(memoized, options)
      return memoized
    }

    // One trace per request resolution covers resolve + lifecycle + connect, and is stamped with
    // the resolved tenant id once it is known. CTR-02: that stamp used to be
    // `TelemetryService.setTenant`, which annotated whatever OpenTelemetry span happened to be
    // active, and it is the annotation handle now. The trace opens BEFORE the tenant is resolved,
    // which is why the stamp cannot be an opening attribute: the channel publishes one context
    // object for the whole call, so what is written inside reaches the `asyncEnd` subscriber.
    return tracer.withSpan('tenancy.http.resolve', {}, async (trace) => {
      const repo = await resolveTenantRepository()

      const result = await resolveTenant(this)
      let tenant: TenantModelContract | null = null

      try {
        if (result?.type === 'id') {
          assert(isUuidV4(result.tenantId), new MissingTenantHeaderException())
          tenant = await findTenantByIdCached(repo, result.tenantId)
        } else if (result?.type === 'domain') {
          tenant = await repo.findByDomain(result.domain)
        } else {
          throw new MissingTenantHeaderException()
        }
      } catch (err) {
        // Respect an error that already declares an HTTP status (a 400 missing
        // header, a 404 not-found, a 500 config fault): the layer that threw it
        // already decided the right response. A connection-infrastructure outage
        // (even one Lucid tags with a 500) maps to a clean, retry-able 503; any
        // other registry failure (central DB unreachable) likewise fails closed
        // as a 503 rather than leaking a raw Lucid error.
        throw mapTenantConnectError(
          'tenant.lookup',
          err,
          result?.type === 'id' ? result.tenantId : undefined
        )
      }

      if (!tenant) throw new TenantNotFoundException()

      // Fail closed on lifecycle, BEFORE connecting: a soft-deleted or
      // suspended tenant must not be served (nor have a pool opened for it)
      // just because a route group forgot the guard middleware. The guard still
      // runs its own richer checks (provisioning/failed, maintenance bypass,
      // circuit breaker); this is the order-independent floor underneath them.
      assertTenantActive(tenant, options)
      trace.set('tenant.id', tenant.id)

      // LIF-02. `assertTenantActive` above is HTTP's own transport map over the SAME classifier,
      // and it has already refused what HTTP refuses before the authorizer, so the door's set is
      // derived to match what it just allowed and the two cannot disagree. The floor keeps the
      // first word because it answers with a 403 or a 503 and the door, being transport-neutral,
      // cannot. What the door adds is the handle, which is the only way to reach `connect`.
      const scope = admitTenantScope({
        tenant,
        entry: 'request',
        accepts: options?.allowInactive ? OPERATIONAL_ADMITS : HTTP_FLOOR_ADMITS,
      })

      const driver = await getActiveDriver()
      try {
        await driver.connect(scope)
      } catch (err) {
        // A connection-infrastructure outage (an unregistered-connection error
        // Lucid tags with a 500, Postgres down, ECONNREFUSED, timeout) maps to a
        // clean, retry-able 503. A genuinely decided status (the hard-cap 503
        // TenantConnectionLimit, the permanent 500 IsolationConfig misconfig)
        // still passes straight through.
        throw mapTenantConnectError('tenant.connect', err, tenant.id)
      }
      ;(this as any)[TENANT_MEMO_KEY] = tenant
      SCOPE_MEMO.set(this, scope)
      return tenant
    })
  }
)

/**
 * The lifecycle floor for `request.tenant()`: deleted/suspended tenants are
 * rejected with the same 403 the guard middleware would produce, unless the
 * caller explicitly opted into inactive tenants (admin/recovery flows).
 */
function assertTenantActive(
  tenant: TenantModelContract,
  options?: { allowInactive?: boolean }
): void {
  if (options?.allowInactive) return
  // Refuse only what HTTP decides BEFORE the authorizer, which under LIF-01 is the permanent half of
  // the map. That preserves the historical behaviour exactly: `request.tenant()` still serves a
  // provisioning or failed tenant and the guard middleware still gates those later, because those are
  // the retryable half and this gate is not theirs. Exhaustive: a new TenantStatus is a compile error
  // in tenantLifecycleDisposition until it is handled.
  const disposition = tenantLifecycleDisposition(tenant)
  if (disposition.kind === 'refuse' && REFUSED_BEFORE_AUTHORIZER.includes(disposition.permanence)) {
    throw HTTP_REFUSAL[disposition.permanence].exception()
  }
}

/** Names a plugin macro has claimed, to detect collisions across plugins. */
const registeredRequestMacros = new Map<string, symbol>()

/**
 * The deadline one `request.<name>()` macro gets, and it is a request-path number.
 *
 * A macro resolves during a request, so unlike a lifecycle hook it shares the caller's own latency
 * budget, and the number is the authorizer's for the same reason: `AUTHORIZER_DEADLINE_MS` is 1000
 * because a hung plugin callback must not hang the request, and a macro is the same seam one method
 * over. It is a parameter on the registration rather than a field on the spec, which is the same
 * choice `TENANT_HOOK_DEADLINE_MS` makes and for a sharper reason here: a field on
 * `TenantRequestMacroSpec` is published, so a plugin author would be declaring their own budget,
 * and an author who may set their own limit has no limit. The facade threads it, exactly as it
 * threads the plugin name.
 */
export const REQUEST_MACRO_DEADLINE_MS = 1000

/**
 * Install a `request.<name>()` macro that mirrors the built-in `tenant()` macro:
 * memoized per-request under a private `Symbol` (so repeated reads don't
 * recompute), fail-closed when `requireTenant` and no tenant resolves, and
 * COLLISION-checked: a name already taken by `tenant()`, another plugin's macro,
 * or an existing request property throws a {@link RequestMacroCollisionException}
 * rather than silently shadowing. Called by the `definePlugin` facade for each
 * `requestMacros` entry; also usable directly.
 */
export function registerTenantRequestMacro(
  spec: TenantRequestMacroSpec,
  pluginName?: PluginName,
  deadlineMs: number = REQUEST_MACRO_DEADLINE_MS
): void {
  // Re-validate the slug (idempotent, since a definePlugin entry already minted it
  // while a direct caller may not have): it becomes a prototype property and a Symbol tag.
  const name = macroName(spec.name)
  const proto = HttpRequest.prototype as unknown as Record<string, unknown>
  if (registeredRequestMacros.has(name) || typeof proto[name] === 'function') {
    throw new RequestMacroCollisionException(
      `request.${name}() is already defined; choose a unique macro name.`,
      { plugin: name }
    )
  }

  const memoKey = Symbol(`request_macro_${name}`)
  registeredRequestMacros.set(name, memoKey)
  ;(HttpRequest as any).macro(name, async function (this: HttpRequest) {
    const self = this as unknown as Record<symbol, unknown>
    // Presence check (not truthiness) so a macro legitimately resolving to a
    // falsy/undefined value memoizes once instead of recomputing every read.
    //
    // WHAT IS MEMOISED IS THE PROMISE AND NOT THE VALUE, which is F81 and is the whole of this
    // function's repair. The frozen body stored the value AFTER the await, and the comment above it
    // explained with care why the check is for presence rather than truthiness: correct, and
    // correct about the wrong dimension. Two CONCURRENT reads of `request.foo()` both passed the
    // presence check, because nothing was stored yet, and the plugin's resolver ran TWICE. A
    // resolver that is not idempotent, which is the only kind worth memoising, then did its work
    // twice per request. That is this repository's R4 shape at its sharpest: a control resolved,
    // documented and wrong in the one direction that mattered.
    //
    // Storing the in-flight promise closes it by construction rather than by a lock: the second
    // read finds the promise the first read put there and awaits the same settlement, so the
    // resolver runs once however many readers there are and however they interleave. Both reads
    // still see the value, because awaiting a settled promise is what `return self[memoKey]`
    // already did for the sequential case.
    if (memoKey in self) return self[memoKey]
    if (spec.requireTenant) await this.tenant()
    // F81's other half, from the same ledger row: `spec.resolve` was "called raw", so a plugin
    // macro got no deadline, no signal and no attribution while the authorizer chain beside it had
    // all three. It goes through sol's invoker now, which is `20-execution.md`'s wave 5 item, and
    // the capability PLT-01 mints rides the same run.
    const inFlight = executeExtension(async (run) => run.complete(await spec.resolve(this, run)), {
      label: `requestMacro:${name}`,
      timeoutMs: deadlineMs,
      ...(pluginName !== undefined ? { plugin: pluginName } : {}),
    })
    self[memoKey] = inFlight
    // A REJECTION MUST NOT BE MEMOISED, and this is the one way the promise form is weaker than the
    // value form if written without it. A stored rejected promise makes every later read in the
    // same request fail with the first read's error, including a read that would now succeed, and
    // on an unawaited slot it is an unhandled rejection. Clearing the slot on failure restores the
    // frozen behaviour for the error path exactly: the next read tries again.
    try {
      return await inFlight
    } catch (error) {
      delete self[memoKey]
      throw error
    }
  })
}

/** Test-only: remove every plugin-registered request macro so a suite does not
 *  leak macros (or a collision) into the next. */
export function __resetRequestMacrosForTests(): void {
  const proto = HttpRequest.prototype as unknown as Record<string, unknown>
  for (const [name] of registeredRequestMacros) delete proto[name]
  registeredRequestMacros.clear()
}
