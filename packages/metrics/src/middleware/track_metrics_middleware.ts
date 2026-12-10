import { resolveTenantId, tenancy } from '@adonisjs-lasagna/sol'
import { guardedSafeIdentifier } from '@adonisjs-lasagna/sol/sdk'
import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { MetricsService } from '../metrics_service.js'

/**
 * Per-invocation options for {@link TrackMetricsMiddleware} that tune how the
 * per-tenant metrics middleware records request, error, and bandwidth counters.
 * Set `errorThreshold` to choose the HTTP status at or above which a response is
 * counted as an error (default 500), and `bypassInTestEnv` to control whether the
 * middleware short-circuits when running under `app.inTest` (default true).
 */
export interface TrackMetricsOptions {
  /**
   * HTTP status at or above which a response counts as an error. Default `500`,
   * so 5xx responses bump the per-tenant error counter. Lower it (e.g. `400`) to
   * also count client errors.
   */
  errorThreshold?: number
  /**
   * The middleware short-circuits when `app.inTest` is true so the rest of the
   * integration suite isn't gated on Redis. Default `true`; a spec that targets
   * the recording codepath itself opts in by setting this to `false`.
   */
  bypassInTestEnv?: boolean
}

/**
 * Opt-in middleware that feeds the per-tenant metrics pipeline: after the
 * downstream handler runs it records one request, an error at or above `errorThreshold`
 * response, and the response bandwidth from `Content-Length` against the resolved
 * tenant. Those three counters are the whole of the sink's closed vocabulary, and they go
 * through `MetricsService.emitBuiltIn` into the counter store the provider wired, which is Redis
 * where the optional peer is installed and an in-process map where it is not.
 * `tenant:metrics:flush` drains them into `backoffice.tenant_metrics`.
 *
 * THE FROZEN PROSE NAMED A READER THAT DOES NOT EXIST HERE, and the correction belongs where the
 * claim was written rather than in a record: it called those rows "the data the `reporting`
 * satellite reads", and no such package exists in this repository or in the carry's seven. What
 * reads `tenant_metrics` today is this package's own monthly rollup and its doctor check.
 *
 * Recording is **fail-open**: a metrics backend error never breaks the request,
 * and the downstream handler's own error always propagates untouched (only the
 * recording is swallowed). Register it like `RateLimitMiddleware`, whose shape of a named export
 * beside a default binding this module copies, because the package barrel reaches it with
 * `export *` and a star carries no default: the host adds it to its kernel or a route group;
 * there is no config block.
 */
export default class TrackMetricsMiddleware {
  /**
   * Override hook so unit specs can simulate `app.inTest === true` without
   * booting AdonisJS.
   */
  protected isTestEnv(): boolean {
    return (app as any)?.inTest === true
  }

  /**
   * Seam (same pattern as the rate-limit middleware) so unit specs can drive
   * attribution without an AsyncLocalStorage context.
   */
  protected currentTenantId(): string | undefined {
    return tenancy.currentId()
  }

  /**
   * Override hook for tests: lets a spec swap in a capturing fake. Production asks the CONTAINER,
   * where the provider bound the service as a singleton, because the landed `MetricsService`
   * takes a seam record it cannot build for itself: a `new` here would reach a store that is
   * Redis on one host and an in-process map on another, which is the provider's decision and not
   * this middleware's.
   *
   * AND THE FROZEN REASON FOR THE LAZY IMPORT IS GONE, SO THE LAZY IMPORT WENT WITH IT. It said
   * production lazy-imports the service "so this module stays importable without a booted app
   * (the service eagerly imports `@adonisjs/lucid/services/db`)", which was true of the frozen
   * service and is false of this one: it imports sol's `/sdk` and its own `types.js` at the top
   * and the flusher's model graph only inside `flush`. So the static import costs this module
   * nothing, and what it buys is that the compiler now reads the container key.
   */
  protected async getMetrics(): Promise<MetricsService> {
    return app.container.make(MetricsService)
  }

  async handle(ctx: HttpContext, next: NextFn, options: TrackMetricsOptions = {}) {
    if (this.isTestEnv() && (options.bypassInTestEnv ?? true)) {
      return next()
    }

    try {
      return await next()
    } finally {
      // Fail-open: a metrics backend error must never break the request, and the
      // downstream error (if any) still propagates out of the finally.
      try {
        await this.record(ctx, options)
      } catch {
        // swallow: recording is best-effort
      }
    }
  }

  protected async record(ctx: HttpContext, options: TrackMetricsOptions): Promise<void> {
    // Attribution: prefer the canonical id the guard already established
    // (`tenancy.currentId()`, always a validated tenant id), then `resolveTenantId`
    // (the SAME chain-aware authority routing uses), so a `resolverChain`
    // deployment records the row under the tenant actually served. Defense-in-depth:
    // it re-reads a client-controlled header/segment and a CUSTOM resolver may mint
    // a non-UUID id, so a non-`SAFE_IDENT` value is forged or injects `:` key
    // structure. Drop it instead of letting it forge another tenant's row in
    // `backoffice.tenant_metrics`. `guardedSafeIdentifier` audits a PRESENT-but-
    // unsafe id (emits `guard.tenant_identifier`); an absent id drops quietly.
    const tenantId = this.currentTenantId() ?? resolveTenantId(ctx.request)
    if (!guardedSafeIdentifier(tenantId, 'metric tenant id')) return

    const metrics = await this.getMetrics()
    await metrics.emitBuiltIn(tenantId, 'requests')

    const threshold = options.errorThreshold ?? 500
    if (ctx.response.getStatus() >= threshold) {
      await metrics.emitBuiltIn(tenantId, 'errors')
    }

    const bytes = parseContentLength(ctx.response.getHeader('content-length'))
    if (bytes !== undefined) {
      await metrics.emitBuiltIn(tenantId, 'bandwidth', bytes)
    }
  }
}

/**
 * Best-effort parse of a `Content-Length` header into a positive integer byte
 * count. Returns `undefined` when the header is absent (streamed responses) or
 * not a positive integer, so bandwidth is only tracked when it's trustworthy.
 */
function parseContentLength(header: unknown): number | undefined {
  if (header === undefined || header === null) return undefined
  const raw = Array.isArray(header) ? header[0] : header
  const n = Number(raw)
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) return undefined
  return n
}

export { TrackMetricsMiddleware }
