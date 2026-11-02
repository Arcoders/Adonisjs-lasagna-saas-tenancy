import type { LucidBaseModelClass } from '../tracks_data_changes.js'
import type { PlaneDeclaredModel } from '../registry.js'

/**
 * The model registry's state, and the test-only mutator that clears it.
 *
 * It lives here and not in `registry.ts` for the reason `boot/tenancy_seam.ts` gives for the two
 * tenancy singletons: `/models` publishes every module in `src/models/`, so a process-wide test
 * mutator left beside `registerModel` would be published API under `24-layout.md`'s rule 9. The
 * state moves with the mutator, because a module-private `let` or `const` cannot be cleared from
 * another module.
 *
 * It is a `Set` keyed by the constructor, so registering the same model twice is one entry: a host
 * that both lists a model and registers it has not made a mistake, and a double entry would make
 * the census of planes this feeds disagree with the tree.
 */
export const modelRegistry = new Set<LucidBaseModelClass & PlaneDeclaredModel>()

/**
 * Test-only: forget every registration. Never called from runtime code; a registry is as long-lived
 * as the process that filled it.
 */
export function __resetModelRegistryForTests(): void {
  modelRegistry.clear()
}
