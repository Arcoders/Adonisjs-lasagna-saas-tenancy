import { tracer } from './observability/tracer.js'
import { admitTenantScope } from './scope/active_tenant_scope.js'
import { bindTenantScope, ensureTenantConnected } from './scope/tenant_entry.js'
import type TenantLogContext from './observability/tenant_log_context.js'
import type { BootstrapperContext } from './types/bootstrapper.js'
import { runAsPlatform as openPlatformSession } from './scope/platform_session.js'
import { operatorRequestOf as lookUpOperatorRequest } from './http/operator_request.js'
import { resolveTenantRepository } from './sdk/resolve_tenant_repository.js'
import { resolveTenantId as resolveTenantIdSync } from './http/request_macros.js'
import type { TenantMetadata, TenantModelContract } from './types/contracts.js'
import type { ActiveTenantScope, ScopeAdmissionSet, ScopeEntryKind } from './types/scope.js'
import type { HttpContext, HttpRequest } from '@adonisjs/core/http'
import type {
  OperatorRequestLookup,
  PlatformSession,
  PlatformSessionOptions,
  PlatformSource,
} from './types/platform_session.js'
import { tenancyCache } from './boot/tenancy_seam.js'

/**
 * Canonical entry point for activating a tenant context outside HTTP: queue jobs, scripts, scheduled
 * tasks, custom commands, tests. Since LIF-02 it is also the only door: the classification happens
 * HERE and not in the caller, and what it mints is the one thing an isolation driver will open a
 * connection for.
 *
 * Inside `fn`:
 *
 *   - `AsyncLocalStorage` is bound to the branded `ActiveTenantScope` via `TenantLogContext`, so
 *     `tenantLogger` and any code reading the scope back sees the whole scope and not a tenant id.
 *   - All registered `TenantBootstrapper`s have their `enter()` invoked in registration order; on
 *     exit, `leave()` is invoked in reverse order (errors logged, never rethrown).
 *
 * If any `enter()` throws, the partial `enter` chain is unwound by `BootstrapperRegistry.runScoped`
 * and the original error propagates.
 *
 * WHAT CHANGED FOR A CALLER, and it is breaking on purpose. Entry takes a second argument naming
 * which door this is and what tenant states it accepts, and a tenant outside that set is REFUSED with
 * `TenantLifecycleRefusedException` after LIF-04's event is emitted. Background work that today runs
 * happily against a suspended tenant starts refusing, which `07-lifecycle.md` section 2 measured as
 * ten sites and calls the point of the wave rather than its cost.
 *
 * @example
 *   await tenancy.run(tenant, { entry: 'job', accepts: ['serve'] }, async () => {
 *     const posts = await Post.all()
 *     // ...
 *   })
 */
// The connect-then-bind half of a door moved to `scope/tenant_entry.ts` with SCP-05, because
// `session.enterTenant` is a second door that has to do the same two things in the same order, and
// the two memoized singletons moved with it. See that module for why it is not published.

/** What every door is told: which door it is, and which tenant states it accepts. */
export interface ScopeEntryOptions {
  /** Which door this is. Required, because LIF-04's refusal event reports it and a default would lie. */
  readonly entry: ScopeEntryKind
  /** The states this caller accepts, per LIF-03's vocabulary. Required: there is no default set. */
  readonly accepts: ScopeAdmissionSet
  /**
   * Skip the opt-in SOFT connection cap when this door connects, as `driver.connect`'s own option
   * does. Optional, defaulting to false, and the default is the honest one here rather than an
   * absence standing in for an answer: a request path must be subject to backpressure and an
   * operational path must not be refused by it, so the two differ and the common case is the request.
   * The absolute `maxTenantConnectionsHardCeiling` is unbypassable either way.
   */
  readonly bypassSoftCap?: boolean
  /**
   * SCP-01: this door's validity horizon in milliseconds, clamped by `MAX_SCOPE_HORIZON_MS`.
   * Omitted, the host config and then the default decide. A long operational path declares it.
   */
  readonly horizonMs?: number
}

export async function run<T>(
  tenant: TenantModelContract,
  options: ScopeEntryOptions,
  fn: () => T | Promise<T>
): Promise<T> {
  // One trace per activation carries the tenant id, and both the admission and the tenant connect
  // run inside it so a refusal is traced rather than invisible and the connect's latency is
  // attributed. CTR-02: the trace is a `node:diagnostics_channel` publication now and not an
  // OpenTelemetry span, so when nothing is subscribed, which is every host that has not wired a
  // bridge, this costs a property read and a branch.
  // BGD-01's third sink, and it was the one of the three that was missing. The entry kind already
  // reached the refusal event (`guard.background_refused` carries `entry` in its metadata) and the
  // log context (`tenantEntry` in `tenant_log_context.ts`), and `options.entry` is two statements
  // below, so the span was the gap: a trace could say which tenant was active and not which of the
  // four doors opened it, which is the distinction the invariant exists for. Four callers looked
  // identical to everything downstream, and a trace is the downstream an operator reaches for first.
  return tracer.withSpan(
    'tenancy.run',
    { 'tenant.id': tenant.id, 'tenant.entry': options.entry },
    async () => {
      // LIF-02. Classify before anything opens: a refused tenant must not get a pool, a bootstrapper or
      // a log scope, so this is the first statement and not a check layered over a connection.
      const scope = admitTenantScope({
        tenant,
        entry: options.entry,
        accepts: options.accepts,
        // `exactOptionalPropertyTypes` refuses a present key holding `undefined`, so the field is
        // omitted rather than passed as one.
        ...(options.horizonMs === undefined ? {} : { horizonMs: options.horizonMs }),
      })
      await ensureTenantConnected(
        scope,
        options.bypassSoftCap === undefined ? {} : { bypassSoftCap: options.bypassSoftCap }
      )
      return bindTenantScope(scope, { tenant }, fn)
    }
  )
}

/**
 * HTTP-path analogue of {@link run}. The request already connected the tenant (`request.tenant()` or
 * the universal middleware minted a scope and called `driver.connect()` with it), so this only binds
 * the scope AND runs the bootstrapper enter/leave lifecycle, which the bare `logCtx.run()` the
 * middlewares used before did NOT do. Used by `TenantGuardMiddleware` and `UniversalMiddleware` so a
 * host's custom bootstrapper fires on HTTP requests, not only inside queue jobs. The atomic
 * enter/leave guarantee of `runScoped` ensures `leave()` always pairs a successful `enter()` even when
 * the downstream handler throws.
 *
 * IT TAKES THE SCOPE THE REQUEST PATH ALREADY MINTED rather than minting a second one, and that is
 * `08-scope.md` section 4's rule rather than an optimisation: two mints for one request are two
 * horizons, two admissions and two audit attributions for the same work, which is the three-handles
 * defect `AUDIT-2026-09-14.md` section N argued the design out of. The request path mints once, in
 * `request.tenant()` or in the universal middleware, and hands it here.
 */
export async function runForRequest<T>(
  scope: ActiveTenantScope,
  request: BootstrapperContext['request'],
  fn: () => T | Promise<T>
): Promise<T> {
  return bindTenantScope(scope, { tenant: scope.tenant, request }, fn)
}

/**
 * The currently active tenant id within a `tenancy.run()` scope, or `undefined` outside of one.
 * Synchronous; only returns a value once `tenancy.run()` has been called at least once (so the
 * singleton is cached).
 */
export function currentId(): string | undefined {
  return tenancyCache.logCtx?.currentTenantId()
}

/**
 * The active scope within a `tenancy.run()` scope, or `undefined` outside one.
 *
 * IT DID NOT EXIST UNTIL SCP-01, and that was the ordering rather than an omission: LIF-02 made the
 * `AsyncLocalStorage` store the branded scope but added no accessor, because an accessor nobody
 * reads is the R4 shape this design refuses. SCP-01's per-query horizon comparison is its first
 * reader, so it lands here with it. SCP-04's transaction mint and SCP-05's actor read are the next
 * two.
 */
export function currentScope(): ActiveTenantScope | undefined {
  return tenancyCache.logCtx?.current()
}

/**
 * Seed the cached `TenantLogContext` singleton so `currentId()` reflects the live AsyncLocalStorage
 * the HTTP guard writes to, without waiting for the first `tenancy.run()`. The provider calls this
 * unconditionally at boot, which fixes the case where the adapter's id source depended on whether a
 * queue job had run earlier in the process.
 */
export function primeTenancy(logCtx: TenantLogContext): void {
  tenancyCache.logCtx = logCtx
}

/**
 * Resolve the active tenant model from the repository if a `tenancy.run()` scope is active. Returns
 * `null` outside a scope or if the tenant cannot be found.
 *
 * It re-reads through the repository rather than returning `scope.tenant`, which the scope now
 * carries, because the scope's model is as old as the entry and a caller asking for the tenant in the
 * middle of long work wants the row as it is now. The two are deliberately different answers.
 */
export async function current<
  TMeta extends object = TenantMetadata,
>(): Promise<TenantModelContract<TMeta> | null> {
  const id = currentId()
  if (!id) return null
  const repo = await resolveTenantRepository<TMeta>()
  return repo.findById(id, true)
}

/**
 * SCP-05's door: run `fn` inside a platform session the host attributes and authorizes.
 *
 * This is the only way to obtain a `PlatformSession`, so a read across tenants either happens inside
 * this callback or it reaches an engine that refuses a claimed read with no session row.
 *
 * IT IS DECLARED HERE AND DELEGATES, rather than being re-exported, and ABI-08 is what forces that:
 * `.` owns `src` and MFT-07's rule 1 is non-recursive, so `src/scope/` is a directory this entry does
 * not own and a bare `export { runAsPlatform } from './scope/platform_session.js'` is, in the gate's
 * own words, a side door past MFT-07. The gate found it on this commit's first run. The alternative
 * was to give `.` ownership of `src/scope/`, and that would publish `admitTenantScope` and both mints
 * with it, which is the opposite of what LIF-02 and SCP-04 both rest on: those modules being
 * importable by nobody is the layout doing the work rather than a comment asking for it.
 *
 * So the price is paid here instead, and it is a signature written twice, which discipline rule 3
 * argues against in general. It is the right side to pay: a second spelling of a signature is caught
 * by the compiler the moment the two disagree, and a published mint is caught by nothing.
 */
export function runAsPlatform<T>(
  source: PlatformSource,
  options: PlatformSessionOptions,
  fn: (session: PlatformSession) => T | Promise<T>
): Promise<T> {
  return openPlatformSession(source, options, fn)
}

/**
 * Whether this context is one sol's HTTP middleware dispatched, and its operator request token if so.
 *
 * A host asks this before opening an operator session, because a context sol did not dispatch answers
 * `not-dispatched` and the session is refused. A satellite that dispatches its own requests gets that
 * answer for every one of them, which is SCP-05's fourth honest limit.
 *
 * Declared here and delegating, for the reason {@link runAsPlatform} above gives.
 */
export function operatorRequestOf(ctx: HttpContext): OperatorRequestLookup {
  return lookUpOperatorRequest(ctx)
}

/**
 * The tenant id for a request, resolved SYNCHRONOUSLY through the same chain routing serves.
 *
 * It is the attribution helper, and the distinction from `request.tenant()` is the whole reason it is
 * published: `request.tenant()` is async because a `domain` hit needs a repository lookup, while an
 * attribution decision sits on a hot path and takes the sync answer, degrading to `undefined` rather
 * than awaiting. Sol's own rate-limit middleware attributes by it, and
 * `boot/resolution_wiring.ts` names metrics attribution beside it as the second consumer, which is
 * what this publication serves: wave 10's `track_metrics_middleware` row is that consumer arriving in
 * a satellite, and the frozen body reached into `src/extensions/request.ts` for it.
 *
 * DECLARED HERE AND DELEGATING, for the reason {@link runAsPlatform} above gives at length: `.` owns
 * `src` non-recursively, so `src/http/` is a directory this entry does not own and a bare re-export
 * is a side door past MFT-07. Giving `.` ownership of `src/http/` would publish the five
 * `__*ForTests` hatches of `request_macros.ts` along with its error mappers, eighteen names for the
 * one that was asked for, which is measured rather than feared.
 *
 * Until 2026-12-06 the implementation's own docblock claimed it was already "exposed on the root
 * barrel as the package's single helper from request to tenant id", and no barrel line and no golden
 * carried it. The claim is true as of this declaration; it was prose standing in for a control.
 */
export function resolveTenantId(request: HttpRequest): string | undefined {
  return resolveTenantIdSync(request)
}

export const tenancy = {
  run,
  runForRequest,
  currentId,
  currentScope,
  current,
  runAsPlatform,
  operatorRequestOf,
}
