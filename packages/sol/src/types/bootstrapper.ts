import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from './contracts.js'

/**
 * The bootstrapper contract, which `.`'s `tenancy` surface names in a published signature.
 *
 * It left `src/scope/bootstrapper_registry.ts` under `24-layout.md`'s rule 9: that module sits in a
 * directory no entry owns, so "moves up" had no referent, and the registry class itself stays
 * unpublished.
 */

/**
 * Context passed to every bootstrapper. `request` is absent in non-HTTP
 * call sites (queue jobs, scripts, scheduled tasks).
 */
export interface BootstrapperContext {
  tenant: TenantModelContract
  request?: HttpContext['request'] | undefined
}

/**
 * A unit of per-tenant context activation. `enter` runs when the tenant
 * context becomes active; `leave` runs when it deactivates (LIFO with the
 * order bootstrappers were registered). `enter` errors propagate; `leave`
 * errors are logged but do not block other teardown.
 */
export interface TenantBootstrapper {
  readonly name: string
  enter(ctx: BootstrapperContext): void | Promise<void>
  leave?(ctx: BootstrapperContext): void | Promise<void>
}
