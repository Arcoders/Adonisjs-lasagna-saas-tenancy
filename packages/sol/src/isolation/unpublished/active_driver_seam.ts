import type IsolationDriverRegistry from '../registry.js'

/**
 * The memoized registry behind `getActiveDriver()`, and the two test-only mutators that touch it.
 *
 * They live here and not in `active_driver.ts` because `/isolation` publishes every module directly
 * in `src/isolation/`: a process-wide test mutator left in `active_driver.ts` would be published API
 * (`24-layout.md` rule 9, the user's decision of 2026-09-25 under MFT-07). The state moves with the
 * mutators, because both assign the binding and a module-private `let` cannot be assigned from
 * another module.
 */
export const activeDriverCache: { registry: IsolationDriverRegistry | undefined } = {
  registry: undefined,
}

/**
 * Test-only: forget the cached registry so the next `getActiveDriver()`
 * call resolves freshly from the container (or from a manually-injected
 * registry via `__setActiveDriverRegistryForTests`).
 */
export function __resetActiveDriverCache(): void {
  activeDriverCache.registry = undefined
}

/**
 * Test-only: inject an `IsolationDriverRegistry` directly, skipping the
 * container. Used by unit tests so they don't have to boot the full
 * AdonisJS app.
 */
export function __setActiveDriverRegistryForTests(registry: IsolationDriverRegistry): void {
  activeDriverCache.registry = registry
}
