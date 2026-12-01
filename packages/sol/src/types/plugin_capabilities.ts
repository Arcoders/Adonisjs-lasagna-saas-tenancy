import type { PluginName } from '../sdk/brands.js'

/**
 * PLT-01's published type: what one plugin invocation may do, as a value the invocation carries.
 *
 * `10-platform.md`'s PLT-01 replaces a chain of four links whose first was never connected.
 * `pluginScope.run` was the only way into the plugin execution scope and it had zero call sites in
 * any `src/`, so the three production controls that read that scope were live, correct code
 * evaluating a predicate false at every call, and `sdk/plugin_permissions.ts` offered the inertest
 * of them as its reason for not enforcing a declared permission. What closes it is that the thing a
 * control reads is no longer a predicate anyone has to remember to arm: it is this object, and the
 * callback's own signature will not let an invocation happen without one.
 *
 * WHY THE BRAND IS DECLARED HERE AND MINTED ELSEWHERE, the arrangement `scope.ts` carries twice and
 * `platform_session.ts` four times. {@link PLUGIN_CAPABILITIES} is a `unique symbol` this module
 * declares and does NOT export, so no other module can write the property and a literal of the right
 * shape is a type error at every call site. A brand cannot stop a cast, because nothing in
 * TypeScript can, so there is one sanctioned assertion behind a function that cannot return without
 * having derived the posture, and `active_tenant_scope_mint.spec.ts` holds it to one site.
 *
 * EVERY MEMBER HAS EXACTLY ONE READER AND THAT IS DELIBERATE. `tenantPlane` is read by the tenant
 * adapter, `hostSingletons` by the core-access funnel, `sensitiveCapabilities` by the capability
 * registry, and `plugin` by the three guard emissions and by the doctor's unnamed-invocation line.
 * Those are the three controls `10-platform.md` section 2's link two tabulates plus the attribution
 * F26 found missing, so the object is the chain's readers written out and nothing else. A fifth
 * member granting something sol does not mediate would be the R4 shape this bundle is named after,
 * at the moment it is cheapest to avoid, which is why there is no connection handle here: see
 * PLT-01's own block for the measurement that removed it.
 */
// @sol-invariant PLT-01 brand
declare const PLUGIN_CAPABILITIES: unique symbol

/**
 * What an invocation may do on the tenant plane.
 *
 * Two members and no default. The predicate this replaces, `pluginScope.untrustedActive()`, returned
 * a BOOLEAN whose absence meant "allow the write", and its docblock called that fail-closed by
 * construction. A total two-member vocabulary cannot be absent inside an invocation that holds a
 * capability, which is the half PLT-01 closes; what it does not close is that core's own code holds
 * no capability at all, so the adapter still treats "no capability active" as trusted. PLT-01's
 * block says that in those words rather than leaving a reader to find it.
 */
export type TenantPlaneAccess = 'read-write' | 'read-only'

/**
 * Whether an invocation may reach a surface sol funnels, the core singletons and the sensitive
 * capabilities.
 *
 * `denied` is labelled in-process friction in both readers' docblocks and stays labelled that way:
 * a plugin that imports the db service or reconstructs the `TENANT_REPOSITORY` symbol reaches around
 * either funnel, and the Postgres role is what denies a write. Saying so is the point.
 */
export type FunnelAccess = 'granted' | 'denied'

/**
 * The capability object one plugin invocation holds, minted per invocation and derived from what the
 * plugin declared.
 *
 * `plugin` is `undefined` for an UNNAMED invocation, which is `12-contracts.md` section 8's fourth
 * decision taken on 2026-09-15: the invoker's plugin identity is optional, and its absence mints
 * this object at its most restrictive posture so no invocation runs unminted. The cost that decision
 * recorded is that a host seam such as the audit fan-out is then indistinguishable from an anonymous
 * plugin, and PLT-03's doctor is where that is reported.
 */
export interface PluginGrants {
  /** The plugin this object was minted for, or `undefined` for an unnamed invocation. */
  readonly plugin: PluginName | undefined
  /** Whether queries made inside this invocation route to the tenant's writable connection. */
  readonly tenantPlane: TenantPlaneAccess
  /** Whether this invocation may resolve the host singletons the core-access funnel guards. */
  readonly hostSingletons: FunnelAccess
  /** Whether this invocation may provide or consume a `sensitive` capability. */
  readonly sensitiveCapabilities: FunnelAccess
}

/**
 * The branded capability, which is {@link PluginGrants} plus a key only sol can write.
 *
 * THE SPLIT IS WHAT MAKES THE MINT'S ANNOTATION LOAD BEARING, and it is the correction of a shape
 * this package already ships twice. `execute_extension.ts` annotates each literal with a hand-written
 * structural type before asserting it, and says in its own words that the annotation is what makes a
 * field added to the interface a compile error there. It is not: a literal missing a member the
 * branded target requires is still a legal assertion, because the target is then assignable to the
 * source and `as` admits either direction. Naming the unbranded half gives the mint a type it can be
 * annotated with EXACTLY, so a member added to {@link PluginGrants} is a missing-property error at
 * the one mint instead of an absent grant nothing reports. The brand key stays out of reach: it is a
 * `unique symbol` this module does not export, so no other module can write it or name it in an
 * `Omit`.
 */
export interface PluginCapabilities extends PluginGrants {
  /**
   * The brand. Unwritable outside the one mint, and the reason a literal of the right shape does
   * not typecheck: `scope.ts` says the same thing about its own, and this one carries a nominal tag
   * rather than `true` only because the two platform transactions next door needed distinguishing
   * and consistency across the package is worth more than the byte.
   */
  readonly [PLUGIN_CAPABILITIES]: 'PluginCapabilities'
}
// @sol-invariant-end PLT-01
