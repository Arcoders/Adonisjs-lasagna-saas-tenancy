import type { SecretAtRestColumn } from '../secret_at_rest.js'

/**
 * The secret-column registry's state, and the test-only mutator that clears it.
 *
 * It lives here and not in `secret_at_rest.ts` for the reason `models/unpublished/model_registry_seam.ts`
 * gives for the model registry and `boot/config_store.ts` gives for the config singleton: `/secrets`
 * publishes every module in `src/secrets/`, so a process-wide test mutator left beside
 * `registerSecretColumn` would be published API under `24-layout.md`'s rule 9. That is not a
 * hypothetical here. The mutator WAS written beside the public functions, the golden gate put
 * `__resetSecretColumnsForTests` on sol's `/secrets` ABI on its next run, and `src/config.ts` already
 * carries the same correction in prose: a test-only reset exported from a public module is a test
 * seam on the app-facing surface. The state moves with the mutator, because a module-private `Map`
 * cannot be cleared from another module.
 *
 * It is keyed by `table.column` rather than holding the rows in a list, so registering the same
 * column twice is one entry: a satellite loaded twice in one process has not made a mistake. The
 * refusal that matters is a CONTRADICTION rather than a repeat, and it belongs with the public
 * function that admits the row, not here.
 *
 * SOL'S OWN TWO COLUMNS ARE NOT IN THIS MAP, which is what makes the reset's contract safe by
 * construction rather than by a baseline it has to remember. `SECRET_AT_REST_COLUMNS` is a const in
 * `secret_at_rest.ts` and `secretAtRestColumns()` merges it with this map on every call, so clearing
 * the map forgets what a SATELLITE registered and cannot produce a process with no secret columns at
 * all. The model registry reached the same contract the other way round and paid for it: it held
 * sol's own models in the registry itself, so its reset emptied the set and built a state no real
 * deployment can be in, which a boot read then refused inside an unrelated spec. Keeping the
 * baseline out of the mutable half is that lesson applied before it could bite.
 */
export const registeredColumns = new Map<string, SecretAtRestColumn>()

/**
 * Test-only: forget every column A SATELLITE registered. Never called from runtime code; a registry
 * is as long-lived as the process that filled it.
 *
 * Sol's own baseline is untouched because it was never in here, so unlike the model registry's reset
 * this one needs no narrowing and has no second, wider form.
 */
export function __resetSecretColumnsForTests(): void {
  registeredColumns.clear()
}
