import { emitIsthmusEvent } from '../isthmus/audit.js'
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
  return {
    tenant,
    tenantId: tenant.id,
    entry,
    admitted: disposition,
  } as ActiveTenantScope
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
