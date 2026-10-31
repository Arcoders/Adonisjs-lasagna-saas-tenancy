import type BootstrapperRegistry from '../scope/bootstrapper_registry.js'
import type TenantLogContext from '../observability/tenant_log_context.js'

/**
 * The two memoized singletons behind `tenancy`, and the test-only mutator that clears them.
 *
 * They live here and not in `tenancy.ts` because `.` publishes every module directly in `src/`: a
 * process-wide test mutator left in `tenancy.ts` would be published API (`24-layout.md` rule 9, the
 * user's decision of 2026-09-25 under MFT-07). The state moves with the mutator, because
 * `__configureTenancyForTests` assigns both bindings and a module-private `let` cannot be assigned
 * from another module.
 */
export const tenancyCache: {
  logCtx: TenantLogContext | undefined
  registry: BootstrapperRegistry | undefined
} = { logCtx: undefined, registry: undefined }

/**
 * Test-only: inject specific singletons or clear the cache. Not exported
 * from the public package surface (used by unit tests to avoid booting the
 * full Adonis app).
 */
export function __configureTenancyForTests(
  overrides: {
    logCtx?: TenantLogContext
    registry?: BootstrapperRegistry
  } = {}
): void {
  tenancyCache.logCtx = overrides.logCtx
  tenancyCache.registry = overrides.registry
}
