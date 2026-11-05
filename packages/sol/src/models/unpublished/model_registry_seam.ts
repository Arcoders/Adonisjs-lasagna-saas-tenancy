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
 * The models SOL ITSELF registers, from its own module bodies, which a reset must not forget.
 *
 * WHY A BASELINE EXISTS, measured on 2026-11-05. `__resetModelRegistryForTests` used to clear the
 * whole set, and until that date that was indistinguishable from clearing the host's registrations,
 * because sol registered no models of its own. It registers two now, `TenantAuditLog` and
 * `WormLedgerEntryModel`, and they are registered by MODULE EVALUATION rather than by a host: a
 * process that has loaded those modules has them registered, and there is no sequence of host
 * configuration that produces a process where they are not. So a reset that emptied the set produced
 * a state no real deployment can be in, and the first thing to meet it was the boot read that exists
 * to catch exactly that state, `assertSolChainModelsRegistered`, which refused inside a spec about
 * base classes. Making that spec re-register by hand would have been the symptom: every future spec
 * that resets would owe the same two lines, and the one that forgot them would get a refusal about a
 * production defect it had not got.
 *
 * SO THE RESET'S CONTRACT IS NARROWED rather than its callers patched. It forgets what a HOST
 * registered and keeps what sol registered, which is what "reset the registry" meant on the day it
 * was written and what every caller already assumed.
 */
const solOwnedBaseline = new Set<LucidBaseModelClass & PlaneDeclaredModel>()

/**
 * Mark a model as sol's own, so a test reset keeps it. Returns the model, to wrap `registerModel`.
 *
 * It is a declaration at the registration site rather than a list here for the reason
 * `SOL_CHAIN_MODELS` is a value and not an import chain: a list in this file would be a second place
 * naming sol's models, and the model that was added to one and not the other is the failure. A spec
 * holds this set against `SOL_CHAIN_MODELS` in both directions, so a third sol-owned model that
 * registers without declaring itself here is red rather than silently lost on the next reset.
 */
export function __declareSolOwnedModel<T extends LucidBaseModelClass & PlaneDeclaredModel>(
  model: T
): T {
  solOwnedBaseline.add(model)
  return model
}

/** Test-only: sol's own baseline, for the spec that holds it against `SOL_CHAIN_MODELS`. */
export function __solOwnedModelsForTests(): readonly (LucidBaseModelClass & PlaneDeclaredModel)[] {
  return [...solOwnedBaseline]
}

/**
 * Test-only: forget every registration A HOST made, keeping sol's own. Never called from runtime
 * code; a registry is as long-lived as the process that filled it.
 */
export function __resetModelRegistryForTests(): void {
  modelRegistry.clear()
  for (const model of solOwnedBaseline) modelRegistry.add(model)
}

/**
 * Test-only: forget EVERYTHING, sol's own models included, which is a state no real process can be in.
 *
 * USE `__resetModelRegistryForTests` UNLESS THE EMPTY REGISTRY IS THE SUBJECT. This exists for the
 * handful of specs whose subject is the refusal that MEETS an empty derivation, ISO-05's teardown
 * among them: the posture the user took on 2026-11-02 is that a host which derived no relation must
 * refuse to destroy a tenant rather than report success and keep every row, and a spec for that
 * refusal has to be able to build the state it refuses. Sol registering two models of its own makes
 * that state unreachable through the ordinary reset, which is a real narrowing of the production
 * failure and not a reason to stop witnessing the guard: `00-foundation.md` asks that a guard be
 * watched failing, so the state is constructed explicitly, by a function whose name says it is
 * artificial, rather than by widening the reset every other spec uses.
 */
export function __clearModelRegistryForTests(): void {
  modelRegistry.clear()
}
