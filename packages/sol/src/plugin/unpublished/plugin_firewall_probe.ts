import { pluginName } from '../../sdk/brands.js'
import { activePluginCapabilities, enterPluginInvocation } from './plugin_capabilities.js'
import { isTrustedSatellite } from './plugin_env.js'
import { routeTenantPlane } from '../../isolation/unpublished/tenant_plane_routing.js'
import type { TenantPlaneRouting } from '../../isolation/unpublished/tenant_plane_routing.js'

/**
 * PLT-03's probe: mint a capability for a synthetic untrusted plugin and ask where its queries go.
 *
 * WHAT THIS REPLACES, and the line is worth quoting because the invariant is named after it.
 * `commands/plugin_doctor.ts` passed `readOnlyConfigured: config.plugins?.readOnly !== undefined`,
 * and its one reader, `PluginDoctorService#readOnlyPosture`, turned that boolean into the operator's
 * answer to "is untrusted plugin code contained". So a host could produce a green line by setting a
 * config key, which is `10-platform.md` section 2's link four and the fourth of the four links in
 * that chain: a check that reads a configuration to infer a runtime property. PLT-03's statement is
 * that the doctor "answers whether the firewall would fire, by exercising it", and this is the
 * exercise.
 *
 * WHAT IS ACTUALLY EXERCISED, stated precisely because the gap between this and "the firewall works"
 * is where a dishonest version of this module would live. Two real mechanisms run: `
 * enterPluginInvocation`, which is PLT-01's mint and PLT-02's derivation, so a mint that handed a
 * writable plane to an untrusted plugin is caught here; and `routeTenantPlane`, which is the one
 * decision the adapter makes on the query path, so a routing change that stopped containing is
 * caught here too. That is the mutant PLT-03 names, "break the minting so the connection is
 * writable: the check goes red where today it goes green", and it goes red without a database.
 *
 * WHAT IS NOT EXERCISED. No connection is opened and no write is attempted, so nothing here observes
 * Postgres refusing one. The engine half of the firewall is the role's and it needs a cluster. The
 * driver is asked only whether it OFFERS a SELECT-only clone, which is the fact
 * `routeTenantPlane` reads and the one that decides between routing and refusing; whether the clone
 * it would build is really SELECT-only is the driver's own property and is not this probe's claim.
 *
 * THE PROBE NAME IS A REAL PLUGIN NAME AND THAT IS A HOLE WITH A REFUSAL IN FRONT OF IT. The mint
 * derives trust from `TRUSTED_SATELLITES`, so if an operator put this name on the allowlist the probe
 * would mint a GRANTING capability and route writable, and the doctor would report the firewall
 * broken when it is not, or worse read a granting posture as evidence about an untrusted one. There
 * is no reserved-name notion on this surface to make that impossible, so it is asked rather than
 * assumed: {@link probeTenantPlaneFirewall} returns `trustedProbeName` and the doctor reports THAT
 * instead of a firewall verdict, because a probe whose premise failed must not answer the question.
 */
export const FIREWALL_PROBE_PLUGIN = 'sol_firewall_probe'

/** The label the probe's invocation carries, which is what `unnamedInvocations` would show it as. */
export const FIREWALL_PROBE_LABEL = 'plugin-doctor:firewall-probe'

/** What the probe found, which is either a routing outcome or the reason it could not ask. */
export type FirewallProbeResult =
  | { readonly kind: 'routed'; readonly routing: TenantPlaneRouting }
  /** The probe name is on the operator's allowlist, so its invocation is not an untrusted one. */
  | { readonly kind: 'trustedProbeName'; readonly name: string }

/** The facts the probe cannot read for itself, gathered by the command that has the app. */
export interface FirewallProbeInput {
  /** Whether `config.plugins.readOnly` names a role. */
  readonly readOnlyConfigured: boolean
  /** Whether the active isolation driver implements `ensureReadOnlyClient`. */
  readonly driverOffersReadOnly: boolean
}

/**
 * Mint for a synthetic untrusted plugin and return where its queries would be routed.
 *
 * The capability is read back out of the ambient store rather than from the callback's argument, and
 * that is deliberate: the adapter reads the store, so reading the store is what makes this the same
 * question the query path asks. Taking the object the callback is handed would test the derivation
 * and skip the pin, and the pin is half of what PLT-01 landed.
 */
// @sol-invariant PLT-03 choke
export function probeTenantPlaneFirewall(input: FirewallProbeInput): FirewallProbeResult {
  if (isTrustedSatellite(FIREWALL_PROBE_PLUGIN)) {
    return { kind: 'trustedProbeName', name: FIREWALL_PROBE_PLUGIN }
  }
  const probe = pluginName(FIREWALL_PROBE_PLUGIN)
  return enterPluginInvocation(probe, FIREWALL_PROBE_LABEL, () => ({
    kind: 'routed' as const,
    routing: routeTenantPlane({
      readOnlyConfigured: input.readOnlyConfigured,
      activePlane: activePluginCapabilities()?.tenantPlane,
      driverOffersReadOnly: input.driverOffersReadOnly,
    }),
  }))
}
// @sol-invariant-end PLT-03
