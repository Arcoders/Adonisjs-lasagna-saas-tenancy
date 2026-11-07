import type { LucidBaseModelClass } from '../tracks_data_changes.js'
import type { PlaneDeclaredModel } from '../registry.js'

/**
 * What boot does to a model, kept where a model registered AFTER boot can still have it done.
 *
 * WHY THIS EXISTS, MEASURED, AND IT IS WORSE THAN THE ROUND SAID. Finding 20 of the consolidated
 * round of 2026-11-05 reported that boot's two loops are a SNAPSHOT of the model registry: they run
 * `for (const model of new Set([...SOL_BASE_MODELS, ...registeredModels()]))` once, nothing re-runs
 * them, and a model reaches the registry when its module is first imported. The round judged the
 * exposure to be a host whose models are imported lazily by a controller, which is the AdonisJS 6
 * default.
 *
 * It is every host model, not only the lazily imported ones. `app.start(callback)` calls
 * `await this.warmUp()` before its callback (`application-TLzZVFOE.js:2617-2627`), and `warmUp` is
 * what imports the preload files, while `startApp: true` runs `app.boot()` and THEN `app.start()`
 * (`@adonisjs/core`'s `main-B2M1tZ4I.js:69-73`). So preloads always run after providers have booted:
 * a host that imports its models from `start/models.ts`, which is the careful thing to do and the
 * thing a reader would assume fixes this, still registers them after boot's loops have finished.
 * There is no import order a host can choose that makes the snapshot complete.
 *
 * WHAT A MODEL LOSES WITHOUT THIS. Not the per-statement controls: `45785bd` put SCP-04's compare
 * and SCP-05's authority check on `ModelQueryBuilder.prototype`, which is process-wide and reached
 * by inheritance, so a late model gets both. What it loses is the ROUTING, which is the half only the
 * adapter does: sol's adapter is where the tenant plane's connection is asked of the driver per
 * query and where a backoffice write is schema-qualified. A composed tenant-plane model without it
 * keeps Lucid's own adapter, which routes by `connection` alone, so it queries the host's default
 * connection with no tenant schema. It also loses ISO-12's relation filters, which boot installs
 * from the same registry read.
 *
 * IT IS A SEAM AND NOT A FIELD ON THE REGISTRY, for the reason `model_registry_seam.ts` gives about
 * itself: `/models` publishes every module in `src/models/`, so process-wide mutable state declared
 * there is published API. Boot ARMS this with a wiring function rather than with data, so the
 * knowledge of which plane gets which connection stays in the one place that already had it and
 * cannot drift into a second answer.
 */
type ModelWiring = (model: LucidBaseModelClass & PlaneDeclaredModel) => void

let wiring: ModelWiring | undefined

/**
 * Called by boot once its own loops have run, with the function that wires one model.
 *
 * Arming happens AFTER the loops rather than before, so a model already in the registry is wired
 * exactly once: boot's loops cover everything registered at that moment and this covers everything
 * that arrives later. The two sets do not overlap, which is what keeps `$adapter` from being
 * assigned twice and, more usefully, what keeps this seam from being a second implementation of the
 * loops rather than a continuation of them.
 */
export function armLateModelWiring(wire: ModelWiring): void {
  wiring = wire
}

/**
 * Models that reached the registry after ISO-05's and ISO-06's verification had already run, so the
 * engine backstop was never checked for the relations they declare.
 *
 * ROOT 15 OF THE ROUND OF 2026-11-07, AND IT IS THE RESIDUE OF ROOT 2 OF THE ROUND BEFORE IT. That
 * repair moved the choke to provider `ready`, which is the first phase whose registry is complete
 * for a host that imports its models from a preload. It is NOT complete for a model imported lazily
 * by a controller, which is the AdonisJS 6 default: such a model registers after `ready`, and this
 * seam's own wiring covers its ROUTING and ISO-12's filters while nothing re-runs the catalog probe.
 * So the two host shapes are mutually exclusive and each had a gap: the eager one had root 3's
 * migration deadlock and the lazy one has this.
 *
 * WHY THIS IS A RECORDED SET AND NOT A REFUSAL. `wireLateModel` runs during module evaluation of the
 * host's own model file and promises in writing never to throw, which finding 9 of the round of
 * 2026-11-06 established by breaking it: a throw there stopped a host that served every route from
 * finishing `app.start()`. And a catalog probe is a database round trip, which cannot be made from a
 * module body. So the honest answer is to record WHICH relations went unverified and let a reader
 * ask, rather than to claim a verification that did not happen or to invent a refusal in the one
 * place that must not refuse. `node ace doctor` and the boot warning both read this.
 *
 * THE STRONGER SHAPE IS STILL THE ONE THE CODE NAMES: arm the derivation and run it from the first
 * tenant connection, as `derive_connection_ceiling.ts` already does with its retry. That closes both
 * host shapes at once and is what this set should become.
 */
const lateUnverified = new Set<string>()

/**
 * Every relation ISO-05 and ISO-06 did not see, in registration order.
 *
 * It answers a QUESTION rather than a count, because the useful fact for an operator is which table
 * is unverified: a count tells them something is wrong and not what to migrate.
 */
export function lateUnverifiedRelations(): readonly string[] {
  return [...lateUnverified]
}

/** Test-only: forget what was recorded, beside the state it forgets. */
export function __resetLateUnverifiedRelationsForTests(): void {
  lateUnverified.clear()
}

/**
 * Wire a model that reached the registry after boot, or do nothing if boot has not run.
 *
 * Doing nothing before boot is correct and not a gap: boot's own loops read the registry, so a model
 * registered first is wired by them. This is only the other half of the same job.
 *
 * It never throws. `registerModel` is called during module evaluation of a host's model file, so a
 * throw here would surface as an import failure of the host's own model with sol's stack in it, and
 * the states this could refuse are states boot's refusals already own: `planeOf` is total and throws
 * on an undeclared plane at the first query, and `check-model-declarations.mjs` holds the source.
 */
export function wireLateModel(model: LucidBaseModelClass & PlaneDeclaredModel): void {
  // THE RECORD IS TAKEN ONLY WHEN WIRING IS ARMED, and that condition is the whole of what makes it
  // mean anything: arming happens at the end of boot's loops, so a model reaching the registry while
  // `wiring` is undefined was seen BY those loops and by ISO-05's and ISO-06's verification after
  // them. A model arriving once this is armed is one the verification has already run without. See
  // `lateUnverifiedRelations` for root 15 and for why this is a record and not a refusal.
  if (wiring === undefined) return
  wiring(model)
  const table = (model as unknown as { table?: unknown }).table
  if (typeof table === 'string' && table !== '') lateUnverified.add(table)
}

/**
 * Test-only: forget that boot ran.
 *
 * Beside its mutator, which is where this package has put mutable module state since
 * `__resetSecretColumnsForTests` reached the published golden on 2026-11-05.
 */
export function __resetLateModelWiringForTests(): void {
  wiring = undefined
}
