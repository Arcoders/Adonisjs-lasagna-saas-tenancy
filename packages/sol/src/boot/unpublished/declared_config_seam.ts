import type { MultitenancyConfig } from '../../types/config.js'

/**
 * Which optional isolation fields the HOST actually wrote, as opposed to which ones resolved to a
 * default. The state and its mutator live together in a seam, which is where this package puts
 * mutable module state so a test reset cannot reach the published surface.
 *
 * WHY THIS EXISTS, MEASURED. `CONFIG_DEFAULTS` folds an absent `isolation.maxTenantConnections`
 * into the constant 50, and after that nothing can tell a host that chose 50 from a host that
 * chose nothing. The derived connection ceiling needs that distinction, because the two answers
 * are opposite: a value the host wrote is a claim sol should refuse if the server cannot hold it,
 * and a value sol invented is not something to refuse a host over. Folding the two together is
 * this repository's own R6 shape, an absence carried in the same representation as an answer, and
 * the cost of it was measured by the round of 2026-11-05: sol's default appetite is 530 sockets at
 * peak, so every PostgreSQL under 543 refused the boot of a host that had configured nothing, and
 * the operator was walked into it by sol's own warning telling them to declare
 * `isolation.deploymentNodes`.
 *
 * It is a seam rather than a field on `ResolvedIsolationConfig` for two reasons. That type is
 * PUBLISHED and declares `maxTenantConnections` required through
 * `Required<Pick<IsolationConfig, ...>>`, so making the absence visible there is an ABI change for
 * a fact no host should be reading. And a field on `IsolationConfig` would be a field a host could
 * SET, which is worse than useless: whether a host declared something is not itself configurable.
 *
 * It records the DECLARATION and never the value. A reader that wants the number reads the resolved
 * config, which is the one answer to what the number is.
 */
const declared = new Set<keyof NonNullable<MultitenancyConfig['isolation']>>()

/**
 * Called with the host's own object, before resolution folds its absences.
 *
 * TWO CALLERS AND THE SECOND IS CONDITIONAL, which is finding 5 of the round of 2026-11-06.
 * `defineConfig` calls this first, because that is where the host's literal is, and `setConfig`
 * calls it only for an object `resolveConfig` has not already marked. It was `setConfig` alone, and
 * on the documented install `setConfig` is handed a config `defineConfig` already resolved, so this
 * function was reading sol's own defaults and recording every isolation field as declared.
 *
 * Every key the host wrote is recorded, including one written as `undefined`, which is NOT counted:
 * `{ maxTenantConnections: undefined }` is a host saying nothing, and `in` would call it a
 * declaration. That distinction is the whole subject of this module, so it is drawn by the value
 * and not by key presence.
 */
export function recordDeclaredIsolationFields(config: MultitenancyConfig): void {
  // IT ACCUMULATES AND NO LONGER CLEARS, which is root 12 of the round of 2026-11-07.
  //
  // `declared.clear()` made a second call forget the first, and `defineConfig` is PUBLISHED, so any
  // second call anywhere in the process, a satellite's or a host's, silently emptied the record of
  // what the host had written. Every field then read as undeclared, which is the FAIL-OPEN
  // direction: sol stops refusing a configuration the server cannot hold and goes back to inventing
  // an appetite, which is the 530-socket boot refusal this seam exists to have prevented.
  //
  // The union is also the right ANSWER rather than merely the safe one. The question this module
  // exists to answer is "did the host write this field", and a field written in any config the host
  // authored was written by the host. Only `__resetDeclaredConfigForTests` empties it, which is what
  // keeps a test from inheriting another's declarations.
  const isolation = config.isolation
  if (!isolation) return
  for (const [key, value] of Object.entries(isolation)) {
    if (value !== undefined) {
      declared.add(key as keyof NonNullable<MultitenancyConfig['isolation']>)
    }
  }
}

/**
 * Whether anything has been recorded yet, which `setConfig` reads before recording.
 *
 * ROOT 12'S OTHER HALF. `resolveConfig` leaves a NON-ENUMERABLE mark and `setConfig` records only an
 * object that lacks it, which is correct for the documented install and for a hand-built literal. A
 * spread, a `structuredClone` or a JSON round trip all drop a non-enumerable property, and
 * `export default { ...defineConfig({...}), extraKey }` is an ordinary line to write: the clone
 * arrived at `setConfig` looking unresolved, so sol's own defaults were recorded as the host's
 * declarations and finding 5's boot refusal came back for a host that had declared nothing.
 *
 * So `setConfig` now records only when the object is unmarked AND nothing has been recorded yet. On
 * every path where `defineConfig` ran, the truth is already in the set and a clone cannot overwrite
 * it; on the path where it did not, the set is empty and the host's own literal is what gets read.
 */
export function hasRecordedDeclaredIsolationFields(): boolean {
  return declared.size > 0
}

/** Whether the host wrote this isolation field itself, rather than resolving to sol's default. */
export function isIsolationFieldDeclared(
  field: keyof NonNullable<MultitenancyConfig['isolation']>
): boolean {
  return declared.has(field)
}

/**
 * Test-only: forget what was recorded.
 *
 * It sits here with the mutator, not beside the readers, because a reset exported next to the
 * public functions is a reset the api-extractor golden publishes. That happened in this package on
 * 2026-11-05 with `__resetSecretColumnsForTests`, which is why every mutable module state here
 * moves with its mutator into an `unpublished/*_seam.ts`.
 */
export function __resetDeclaredConfigForTests(): void {
  declared.clear()
}
