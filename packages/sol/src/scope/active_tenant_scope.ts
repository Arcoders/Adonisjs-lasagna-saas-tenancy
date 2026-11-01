import { emitIsthmusEvent } from '../isthmus/audit.js'
import { getConfig } from '../config.js'
import { horizonExpiry } from './horizon.js'
import TenantLifecycleRefusedException from '../exceptions/tenant_lifecycle_refused_exception.js'
import { tenantLifecycleDisposition } from '../middleware/unpublished/tenant_lifecycle_disposition.js'
import type { TenantModelContract } from '../types/contracts.js'
import type { ActiveTenantScope, ScopeAdmissionSet, ScopeEntryKind } from '../types/scope.js'

/**
 * LIF-02's door, and the ONE place an `ActiveTenantScope` is made.
 *
 * Everything the invariant is worth rests on this module being the only one that casts. The brand in
 * `types/scope.ts` makes a literal a type error everywhere; it cannot make a cast one, because no
 * construct in TypeScript can. So this is the same arrangement `sdk/brands.ts` carries for the
 * identifier brands, one sanctioned assertion behind a function that cannot return without having
 * decided, and the guard is a scan rather than the compiler. `07-lifecycle.md`'s LIF-02 says that in
 * those words, and saying it is the honest half: a second cast somewhere else would reopen the hole
 * silently, which is why the scan counting cast sites is a guard and not a convenience.
 *
 * IT LIVES IN `src/scope/`, WHICH IS PUBLISHED BY NO ENTRY, and that is the layout doing the work
 * rather than a comment asking for it: `24-layout.md` section 3 gives this directory no entry, so
 * `admitTenantScope` cannot be imported by a host or a satellite at all. A satellite names the TYPE,
 * which `/types` publishes, and has no way to mint one. The classification is performed here and not
 * by a caller, which is LIF-02's Statement, so a caller cannot classify generously and then mint.
 *
 * WHY THE REFUSAL IS A THROW AND NOT A RETURN. `tenancy.run<T>` is generic in what the callback
 * returns and a refused tenant has no `T`, so a union return would put an absence in the same
 * representation as a real answer at every call site in the package, which is the R6 shape
 * `design/core-readiness` counted 39 times in the old core. The throw is typed and carries the
 * permanence, so each transport answers it with its own LIF-01 map.
 */

/** What the door is told at entry. */
export interface ScopeAdmissionRequest {
  readonly tenant: TenantModelContract
  /** Which door this is, carried into the scope and into LIF-04's event. */
  readonly entry: ScopeEntryKind
  /**
   * What the caller declares it accepts, in the classifier's own vocabulary. Required, which is the
   * half of LIF-03 that had to land with LIF-02: a door admitting `serve` alone would refuse
   * `tenant:migrate` on the provisioning tenants migration exists to make active, measured as four of
   * the shipped migration commands selecting with `includeDeleted: true` and no status filter.
   */
  readonly accepts: ScopeAdmissionSet
  /**
   * SCP-01: how long this scope stays valid, in milliseconds. Optional, and the precedence is
   * door, then host config, then `DEFAULT_SCOPE_HORIZON_MS`, with every route clamped to
   * `MAX_SCOPE_HORIZON_MS`.
   *
   * It is per-door rather than global because the cost is per-door: `08-scope.md` section 6 prices
   * SCP-01 as "the invariant most likely to be rejected on contact with real workloads", so a path
   * that genuinely runs long says so HERE and appears in review, instead of every host raising one
   * number to suit its slowest job.
   */
  readonly horizonMs?: number
}

/**
 * Classify the tenant and either mint the scope or refuse.
 *
 * On a refusal it emits LIF-04's event BEFORE throwing, so the observability lands whether or not the
 * caller catches, and then throws {@link TenantLifecycleRefusedException}. The emission is
 * best-effort by construction (`emitIsthmusEvent` never throws out of the limiter or the dispatcher),
 * so it can delay a refusal but never replace one, which is LIF-04's stated fail posture.
 */
export function admitTenantScope(request: ScopeAdmissionRequest): ActiveTenantScope {
  const { tenant, entry, accepts } = request
  const disposition = tenantLifecycleDisposition(tenant)

  const admission = disposition.kind === 'serve' ? 'serve' : disposition.reason
  if (!accepts.includes(admission)) {
    // LIF-04. A refusal that only stopped the work would turn a data-corruption bug into a job that
    // quietly does nothing, which `07-lifecycle.md` calls better and still not operable. The row is
    // `guard.background_refused` on the guard plane: see the registry entry for why the id is not the
    // `lifecycle.background_refused` the invariant wrote.
    emitIsthmusEvent('guard.background_refused', {
      tenantId: tenant.id,
      metadata: {
        entry,
        reason: admission,
        permanence: disposition.kind === 'refuse' ? disposition.permanence : 'permanent',
        // The declared set, so an operator reading the event can tell a site that forgot to widen its
        // accepts from a tenant that is genuinely in the wrong state.
        accepts: [...accepts].join(','),
      },
    })

    // `serve` is unreachable here: it is a member of every set that admits anything at all, and a
    // caller declaring it still refuses a serving tenant only by declaring an empty set, which LIF-03
    // makes unconstructible. Until then, an empty set refuses everything with a permanent verdict,
    // which is fail-closed and is the right direction to be wrong in.
    throw new TenantLifecycleRefusedException({
      tenantId: tenant.id,
      entry,
      permanence: disposition.kind === 'refuse' ? disposition.permanence : 'permanent',
      reason: disposition.kind === 'refuse' ? disposition.reason : 'unrecognised-status',
    })
  }

  // THE ONE SANCTIONED ASSERTION. Everything above it has decided; the cast adds the brand to a value
  // whose provenance is this function and nothing else.
  //
  // THE CAST IS ALSO WHY A NEW FIELD ON THE BRAND DOES NOT BREAK THE BUILD HERE, which is worth
  // knowing: when SCP-01 added `expiresAt` the package typechecked clean with this object still
  // missing it, because an assertion does not check the shape it asserts. That is the honest cost of
  // the one cast, and it is why the scan in `active_tenant_scope_mint.spec.ts` holds it to a single
  // site rather than trusting the compiler to notice a second one.
  return {
    tenant,
    tenantId: tenant.id,
    entry,
    admitted: disposition,
    expiresAt: horizonExpiry(Date.now(), request.horizonMs, configuredHorizonMs()),
  } as ActiveTenantScope
}

/**
 * The host's configured horizon, or `undefined` when there is no booted config to read.
 *
 * `getConfig()` throws in an unbooted process, and the mint runs in exactly such a process in every
 * unit spec and in a bare script. Swallowing that is right here and would be wrong almost anywhere
 * else: the fallback is `DEFAULT_SCOPE_HORIZON_MS`, a SHORTER horizon than a host would configure,
 * so a missing config fails closed rather than open.
 */
function configuredHorizonMs(): number | undefined {
  try {
    return getConfig().scope?.horizonMs
  } catch {
    return undefined
  }
}

/**
 * The admission set that reproduces the frozen HTTP floor exactly: `request.tenant()` refused what
 * HTTP decides before the authorizer, which under LIF-01 is the permanent half, and served the
 * retryable half so the guard middleware could gate it later with its richer checks.
 *
 * It is derived from the classifier's own vocabulary rather than written out, so a reason added to
 * one of the two halves lands here without an edit. The derivation is the same shape
 * `REFUSED_BEFORE_AUTHORIZER` already uses in `http_refusal.ts`, and it is here rather than there
 * because what it describes is a door's accepts set and not a status map.
 */
export const HTTP_FLOOR_ADMITS: ScopeAdmissionSet = [
  'serve',
  'provisioning',
  'failed',
  'unrecognised-status',
]

/**
 * What an operational path that must reach a tenant in any state declares: migrations, seeding,
 * reprovisioning, the doctor and the healer. Every member is spelled out rather than derived from
 * "everything", because LIF-03's scan counts the sites that admit a refused tenant and a set that
 * said `...TENANT_REFUSAL_REASONS` would make all of them one site in the count.
 */
export const OPERATIONAL_ADMITS: ScopeAdmissionSet = [
  'serve',
  'suspended',
  'soft-deleted',
  'deleted-status',
  'provisioning',
  'failed',
  'unrecognised-status',
]
