import type { MeteringRail } from '../metering/metering_rail.js'

/**
 * Open registry of capabilities a plugin can `provide` and another can `consume`
 * for OPTIONAL, degradable composition, the type-level twin of
 * `SatelliteConfigRegistry`. Core declares it empty; each plugin augments it via
 *
 * ```ts
 * declare module '@adonisjs-lasagna/saas-tenancy/plugin' {
 *   interface LasagnaCapabilities {
 *     email: EmailApi
 *   }
 * }
 * ```
 *
 * so `CapabilityRegistry.consume('email')` is typed `EmailApi | undefined` ONLY in
 * a compilation that imports that plugin. A host that never installs it sees no
 * `email` key. Direct-import + `dependsOn` stays the path for HARD dependencies;
 * this registry is for "use it if installed" degradable composition.
 *
 * ## IT IS NO LONGER EMPTY, AND THE ONE MEMBER IS SOL'S OWN RATHER THAN A SATELLITE'S
 *
 * `metering` arrived with `14-metering.md`'s MTR-05 and it is declared HERE, in the kernel, where
 * a satellite would have been the obvious place. The reason is MTR-04's: sol owns the metering
 * contract, so the capability's NAME and its SHAPE are sol's, and a satellite that augmented this
 * registry with a `metering` of its own would be providing a key nobody else could type against,
 * which is the whole defect `MeteringRail` exists to end. The quotas satellite PROVIDES an
 * implementation of a capability sol declared; it does not declare one.
 *
 * That also means an empty `LasagnaCapabilities` is no longer the state this file is in, which
 * matters because `02-boundary.md` uses that emptiness as its worked example of a contract nobody
 * provides. The example still holds for every key that is not this one.
 */
export interface LasagnaCapabilities {
  /**
   * The quota rail: hold, reconcile and read a tenant's budget.
   *
   * Sol publishes the contract from `/metering` and implements none of it. The `quotas` satellite
   * provides it, and `/metering`'s `METERING_CAPABILITY` is the requirement a consumer resolves it
   * through, which declares `fail-closed` for its absence because the alternative is that a
   * missing npm package becomes unbounded provider spend.
   */
  metering: MeteringRail
}
