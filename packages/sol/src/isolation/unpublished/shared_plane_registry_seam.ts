/**
 * The model list `sharedPlaneRelations()` derives from, and the two test-only mutators that set it.
 *
 * THE FOURTH OF THE SAME CONSTRUCT IN THIS CLUSTER, after `active_driver_seam.ts`,
 * `isolation_precondition_seam.ts` and the seams in `platform_transaction.ts` and
 * `scoped_transaction.ts`. It lives here and not in `shared_plane_relations.ts`'s own directory entry
 * for the reason `active_driver_seam.ts` gives about itself: `/isolation` publishes every module
 * directly in `src/isolation/`, so a process-wide test mutator left in a published module would be
 * published API under `24-layout.md` rule 9. `unpublished/` is given no entry, so MFT-07's barrel
 * scan never reaches this file and no host can name either function.
 *
 * WHY THE REGISTRY CANNOT SIMPLY BE READ IN A SPEC, which is the measurement behind this file rather
 * than a preference. `models/registry.ts` is a process-global `Set` that only ever grows: it has no
 * reset, deliberately, because a host registers its models once at boot and a reset would be a
 * published way to make sol forget them. That is right for the product and it leaves a unit spec with
 * no way to establish a KNOWN registry, because every fixture any spec file registers at module scope
 * is registered for the whole run. One of those fixtures is `FixtureShadowed`, which is ISO-01's
 * shadow witness and declares `static plane: 'tenant'` with no initializer on purpose, so it compiles,
 * passes `registerModel`'s constraint and reads `undefined` at runtime. `deriveSharedPlaneRelations`
 * refuses such a model by design, which is ISO-01's third control, so with it in the registry every
 * call of ISO-12's choke throws and the choke has no witness for anything else it does.
 *
 * THE REFUSAL THAT MAKES IT UNTESTABLE IS ALSO A PROPERTY WORTH KEEPING, and both are specced. One
 * mis-declared model anywhere in a process fails EVERY shared-plane read closed, naming the model
 * that is wrong. That is a wide blast radius and it is the correct one: the alternative is a choke
 * that skips the model it cannot read and answers "no registered model declares that relation" for a
 * relation whose model is right there, which is an absence conflated with a value.
 *
 * `undefined` HERE MEANS "NOTHING INJECTED" AND AN EMPTY ARRAY MEANS "NO MODELS". They are two states,
 * the reader below keeps them apart, and a spec injecting `[]` is asserting that the choke refuses
 * every relation.
 *
 * WHAT KEEPS THEM APART IS THE TYPE AND NOT THE `??`, which is a correction this file's own mutant
 * campaign made rather than a distinction worth drawing twice. An earlier version of this paragraph
 * said a falsiness test would fold an injected empty list into no injection; it would not, because an
 * empty array is truthy in JavaScript, so `[] || registeredModels()` answers `[]` exactly as `??`
 * does. The mutant written to prove the claim came back ALIVE and was withdrawn as equivalent. `??` is
 * still the right spelling here, because it says what it means about a nullish value, and the fact
 * that nothing observable depends on it is the honest statement of what it is worth. What a mutant
 * DOES reach is the reader ignoring the seam altogether, and `backoffice_table.spec.ts` is what holds
 * that.
 */
export const sharedPlaneRegistrySeam: { models: readonly unknown[] | undefined } = {
  models: undefined,
}

/** Test-only: derive the shared-plane relations from `models` instead of from the process registry. */
export function __setSharedPlaneModelsForTests(models: readonly unknown[]): void {
  sharedPlaneRegistrySeam.models = models
}

/** Test-only: forget an injected list, so the next derivation reads the process registry again. */
export function __resetSharedPlaneModels(): void {
  sharedPlaneRegistrySeam.models = undefined
}
