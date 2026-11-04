import type { AppEnvironments } from '@adonisjs/core/types/app'
import type { MultitenancyConfig } from '../../types/config.js'
import type { DriverProtection } from '../driver.js'
import type { EngineCatalog } from '../engine_catalog.js'
import type { LedgerReader } from './derive_protected_relations.js'

/**
 * What ISO-06's choke needs besides the derived relations.
 *
 * It is a record rather than four arguments because the choke takes ONE argument and there is no
 * second one to spread them into, which is the next paragraph's whole subject.
 */
export interface IsolationPreconditionDeps {
  readonly db: LedgerReader
  readonly config: MultitenancyConfig
  readonly protection: DriverProtection
  readonly catalog: EngineCatalog
  /**
   * The process this boot is running in, and it is here rather than being a second argument to the
   * choke for the reason the paragraph below gives about every other collaborator.
   *
   * WHY A BOOT REFUSAL HAS TO KNOW. AdonisJS boots the application before it constructs the
   * migration runner, because `migration:run` declares `startApp: true` and the kernel runs
   * `app.boot()` for exactly that flag. A boot-phase refusal therefore fires inside the command
   * that applies its own repair, and a host that trips one can neither boot nor migrate: the
   * remaining exits are a hand-written psql session this design never mentions, or rolling sol
   * back. The round of 2026-11-04 found three such refusals here and the hardening pass of
   * 2026-09-17 found four elsewhere, so this is the second time the same shape has shipped.
   *
   * It is the ENVIRONMENT and not a boolean, because the decision each refusal takes about it is
   * not the same decision and a boolean would have to pick one of them at this end.
   */
  readonly environment: AppEnvironments
}

/**
 * The injection seam behind `assertIsolationPreconditions`, and the reason it is a module-level seam
 * rather than a second parameter.
 *
 * WHY NOT A SECOND PARAMETER WITH A DEFAULT, which was tried first and the scan refused on its first
 * run over the real package. ISO-06 puts the choke's SOLE ARGUMENT in the scan's subject, and the
 * reason is not tidiness: the collaborators are where a gate can hide. A production caller writing
 * `assertIsolationPreconditions(derived, { ...real, protection: pick(driver) })` leaves the call
 * unconditional, singular and top-level while handing the choke a `protection` that walls no plane,
 * so no plane is armed, no group is probed and the boot reports clean. That is the carried defect
 * restored through a different door. One argument closes the door, and the seam is how the decision
 * stays drivable without an app, which is the property `verify_row_scope_backstop.ts` was written for
 * and which a choke that resolved the container internally would have destroyed.
 *
 * WHY THE SEAM IS NOT ITSELF THE DOOR. A module-level mutator is reachable from any module in the
 * package, so rule 5 of `check-rls-probe-choke.mjs` refuses a call of the setter from any production
 * source but this one. That is the same construct `check-platform-sessions.mjs` uses to keep
 * `HttpContextFactory` out of production code, and it is what makes this seam a test door rather than
 * a second way in.
 *
 * It lives in `unpublished/` for the reason `active_driver_seam.ts` gives: `/isolation` publishes
 * every module directly in `src/isolation/`, so a process-wide test mutator left beside the choke
 * would be published API under `24-layout.md` rule 9. The state travels with the mutator, because a
 * module-private `let` cannot be assigned from another module.
 */
export const isolationPreconditionSeam: { deps: IsolationPreconditionDeps | undefined } = {
  deps: undefined,
}

/**
 * Test-only: hand the choke its collaborators directly, so a spec can drive the provider's whole
 * boot without an AdonisJS container. Pass `undefined` to restore the container-resolving default.
 */
export function __setIsolationPreconditionDepsForTests(
  deps: IsolationPreconditionDeps | undefined
): void {
  isolationPreconditionSeam.deps = deps
}
