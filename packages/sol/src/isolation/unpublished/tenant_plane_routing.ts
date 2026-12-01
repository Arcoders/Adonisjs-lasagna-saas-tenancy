import { assertNever } from '../../sdk/assert_never.js'
import type { TenantPlaneAccess } from '../../types/plugin_capabilities.js'

/**
 * PLT-03's mechanism: the tenant plane's routing DECISION, as a pure function two callers share.
 *
 * WHY THE DECISION HAD TO LEAVE THE ADAPTER, which is the whole of PLT-03 and not a tidying. The
 * invariant asks that `plugin:doctor` answer "whether the firewall would fire, by exercising it, not
 * whether a config key is set", and the line it replaces is
 * `readOnlyConfigured: config.plugins?.readOnly !== undefined`. Exercising it means asking the thing
 * that decides, and until now the thing that decides was four conditions spread across one `if` in
 * the middle of `tenant_adapter.ts`'s `modelConstructorClient`, reachable only by resolving a model
 * against a live tenant connection. A doctor that reimplemented those conditions would be a second
 * copy of the decision, and the day the two disagreed the doctor would be reporting on itself. So
 * there is one function, the adapter calls it on the query path and the probe calls it at doctor
 * time, and what the doctor reports is what the adapter will do.
 *
 * ASKING IS NOT THE SAME AS WRITING, AND THIS IS THE HONEST BOUND. This function answers which
 * connection a query would be routed to. It does not open one, and nothing here observes Postgres
 * refusing a write: the refusal is the role's and it needs a cluster, which is what
 * `design/sol-build/_evidence/` is for. `10-platform.md` section 7's third decision keeps both layers
 * on purpose, the type preventing the call and the connection preventing the write, and this is the
 * first of the two.
 *
 * THE VOCABULARY IS FOUR MEMBERS AND THE FOURTH IS THE ONE THAT WAS INVISIBLE. `writable`,
 * `read-only` and `refuse` are the three arms the frozen `if` had. `unconfigured` is the fall-through
 * it did not name: with no read-only role configured the whole branch is skipped, so a CONTAINED
 * invocation reaches the writable connection, and the only thing that said so was a doctor warning
 * produced by reading the same config key. Folding it into `writable` would have been the R6 shape,
 * an absence sharing a representation with an answer, in the function written to remove one.
 */
export type TenantPlaneRouting =
  /** Not contained: no invocation, or one whose capability grants the plane. Normal routing. */
  | 'writable'
  /** Contained, a role is configured and the driver offers the clone. Routed to SELECT-only. */
  | 'read-only'
  /** Contained and configured, and the driver offers no clone. Denied rather than routed. */
  | 'refuse'
  /** Contained and no role configured, so there is no firewall and the query is writable anyway. */
  | 'unconfigured'

/** What the decision is made from. Three facts, none of which needs a connection to read. */
export interface TenantPlaneRoutingInput {
  /** Whether `config.plugins.readOnly` names a role. The firewall does not exist without one. */
  readonly readOnlyConfigured: boolean
  /** The active invocation's plane, or `undefined` outside any plugin invocation. */
  readonly activePlane: TenantPlaneAccess | undefined
  /** Whether the active driver implements `ensureReadOnlyClient`, which owns the clone. */
  readonly driverOffersReadOnly: boolean
}

/**
 * Where a query made under `input` is routed.
 *
 * Total over the three facts, and the `switch` is closed over the plane vocabulary with `assertNever`
 * in the default: a third member on {@link TenantPlaneAccess} cannot arrive without a decision here,
 * which is the half `10-platform.md` section 2's second defect got wrong when `untrustedActive()`
 * answered one boolean for three different states.
 */
// @sol-invariant PLT-03 derivation
export function routeTenantPlane(input: TenantPlaneRoutingInput): TenantPlaneRouting {
  if (input.activePlane === undefined) return 'writable'
  switch (input.activePlane) {
    case 'read-write':
      return 'writable'
    case 'read-only':
      if (!input.readOnlyConfigured) return 'unconfigured'
      return input.driverOffersReadOnly ? 'read-only' : 'refuse'
    default:
      return assertNever(input.activePlane, 'tenant plane access')
  }
}
// @sol-invariant-end PLT-03
