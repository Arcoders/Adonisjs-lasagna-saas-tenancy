import { getStore } from '../boot/config_store.js'
import { __resetDeclaredConfigForTests } from '../boot/unpublished/declared_config_seam.js'

/**
 * Test-only: clear the config singleton so `getConfig()` throws again, used to
 * exercise the "config unreadable" fail-closed paths. Mirrors
 * `__configureTenancyForTests`; never call it from runtime code.
 *
 * IT CLEARS THE DECLARATION SEAM TOO, which is findings 15 and 17 of the round of 2026-11-06 in one
 * line. `declared_config_seam.ts` records which isolation fields the HOST wrote, and that record is
 * part of what `setConfig` established: clearing the config while leaving the record behind leaves an
 * answer about a configuration that no longer exists, so the next case's `isIsolationFieldDeclared`
 * reads the previous case's host. The seam's own reset had NO caller anywhere, which is a test seam
 * in the R4 shape, and the two facts are the same fact: nobody called it because nobody could be
 * expected to remember a second reset. Calling it from the reset every spec already calls is what
 * makes forgetting impossible, which is the difference between a seam and a convention.
 */
export function __resetConfigForTests(): void {
  getStore().current = null
  __resetDeclaredConfigForTests()
}
