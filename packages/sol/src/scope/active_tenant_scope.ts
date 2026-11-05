import { emitIsthmusEvent } from '../isthmus/audit.js'
import { getConfig } from '../config.js'
import { horizonExpiry } from './horizon.js'
import { openScopedTransaction } from './scoped_transaction.js'
import TenantLifecycleRefusedException from '../exceptions/tenant_lifecycle_refused_exception.js'
import { tenantLifecycleDisposition } from '../middleware/unpublished/tenant_lifecycle_disposition.js'
import type { TenantModelContract } from '../types/contracts.js'
import type {
  ActiveTenantScope,
  ScopeActor,
  ScopeAdmissionSet,
  ScopeEntryKind,
  ScopedTransactionScope,
} from '../types/scope.js'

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

/**
 * `ActiveTenantScope` without its brand: every key the mint actually writes.
 *
 * IT STRIPS SYMBOL KEYS BY SHAPE AND NEVER NAMES THE BRAND, which is what lets it live outside
 * `types/scope.ts`: the brand symbol is a module-private `declare const` there, and
 * `active_tenant_scope_mint.spec.ts` refuses any other module that names it. A mapped type keyed on
 * `K extends symbol` needs no name at all, so this type is derived from the interface rather than a
 * second spelling of it, which is what `00-foundation.md`'s discipline rule 3 asks for.
 *
 * WHY IT EXISTS AT ALL, AND IT CLOSES A MEASURED HOLE. The mint used to build its object literal with
 * no annotation and hand it straight to the assertion, and an assertion does not check the shape it
 * asserts: when SCP-01 added a required `expiresAt` to the interface, this package typechecked clean
 * with the literal still missing it, which SCP-01's own record carries as the honest cost of the one
 * cast. Annotating the literal first fixes that without adding a second assertion. The cast now adds
 * the brand and nothing else, and a field added to `ActiveTenantScope` is a compile error HERE, where
 * it should always have been.
 */
type UnbrandedTenantScope = {
  [K in keyof ActiveTenantScope as K extends symbol ? never : K]: ActiveTenantScope[K]
}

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
   * SCP-05: on whose authority this door is being opened. Optional HERE and required on the scope,
   * and the asymmetry is the point rather than an oversight.
   *
   * WHY THE DEFAULT IS NOT AN ABSENCE STANDING IN FOR AN ANSWER, which is the R6 objection this
   * design would otherwise owe. There are two actors and the scope always names one of them: what
   * omitting this says is `{ kind: 'tenant' }`, written by the mint below, so no scope leaves here
   * with the question open. The alternative was to require it at every door, which is fifteen call
   * sites writing the same literal and a reviewer reading past all fifteen, and the thing worth
   * reviewing is the ONE site that passes anything else.
   *
   * THAT ONE SITE IS `session.enterTenant` AND IT CANNOT BE REACHED ANOTHER WAY. A `platform` actor
   * carries a `PlatformSession`, whose only producer is `tenancy.runAsPlatform`, so a caller
   * cannot name an actor it does not hold. And this request type is not published: `src/scope/` is
   * owned by no entry, so `admitTenantScope` is importable by no host and no satellite, which is why
   * the field can live here at all. `tenancy.run`'s own published options deliberately do NOT carry
   * it: a door that took an actor would be a door that skipped `enterTenant`'s grant check and its
   * entry row while still minting a scope the adapter trusts.
   */
  readonly actor?: ScopeActor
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

    // `serve` IS REACHABLE HERE, AND THE COMMENT THAT SAID OTHERWISE IS FINDING 18 OF THE ROUND OF
    // 2026-11-04. The old text argued that `serve` is a member of every set admitting anything at
    // all, so only an empty set could refuse a serving tenant, and LIF-03 made an empty set
    // unconstructible. LIF-03 made the set a NON-EMPTY TUPLE, which is a different thing:
    // `accepts: ['suspended']` is non-empty, legal, and refuses a healthy tenant.
    //
    // WHAT THAT COST, because it was not a cosmetic misreport. The branch fabricated
    // `reason: 'unrecognised-status'` and `permanence: 'permanent'` for a tenant that was SERVING, so
    // a job over an active tenant was dead-lettered with an alert, HTTP answered 403 and a command
    // exited 3, all carrying the one diagnostic this vocabulary reserves for corrupt or
    // version-skewed data. An operator paged by it would go looking at the tenant's row, which is
    // fine, and the defect is in the call site's `accepts`.
    //
    // So nothing is fabricated: the reason is the ADMISSION that was not accepted, which needs no new
    // vocabulary because `ScopeAdmission` already carries `serve` beside every refusal reason. A
    // serving tenant refused by a narrow door now says the tenant is serving, and the event beside it
    // already carries the declared set, so the two together name the door and the state.
    //
    // THE PERMANENCE STAYS PERMANENT and that is not the fabrication half. Retrying cannot help: the
    // tenant is healthy and the door is narrow, so the thing that has to change is the call site, not
    // the tenant. What was wrong was diagnosing corrupt data, not declining to retry.
    throw new TenantLifecycleRefusedException({
      tenantId: tenant.id,
      entry,
      permanence: disposition.kind === 'refuse' ? disposition.permanence : 'permanent',
      reason: admission,
    })
  }

  // THE ONE SANCTIONED ASSERTION. Everything above it has decided; the cast adds the brand to a value
  // whose provenance is this function and nothing else.
  //
  // THE CAST USED TO BE WHY A NEW FIELD ON THE BRAND DID NOT BREAK THE BUILD HERE, and SCP-04 closed
  // that: when SCP-01 added `expiresAt` the package typechecked clean with this object still missing
  // it, because an assertion does not check the shape it asserts. The literal is now annotated
  // `UnbrandedTenantScope` first, so the compiler checks every key the mint writes and the assertion
  // adds the brand alone. What the assertion still cannot do is stop a SECOND one somewhere else,
  // which is why the scan in `active_tenant_scope_mint.spec.ts` holds it to a single site.
  //
  // SCP-04 ADDED A MEMBER THAT IS A FUNCTION, and the three facts it closes over are built first
  // rather than read back off the object. The cast is what gives this value its type, so inside the
  // literal there is no `ActiveTenantScope` to hand the mint: a `this` reference or a second
  // assertion would both be ways around that, and the second would be a second site in the count
  // the scan above holds at one.
  // The plane is NOT one of these, and that is ISO-02's change to this file: it is a property of one
  // transaction rather than of the scope, since a scope mints against either plane and each call says
  // which. So the three facts that are the scope's own are built once, and the fourth joins them per
  // call below, which keeps the projection a single object the mint freezes.
  const facts: Omit<ScopedTransactionScope, 'plane'> = {
    tenantId: tenant.id,
    entry,
    expiresAt: horizonExpiry(Date.now(), request.horizonMs, configuredHorizonMs()),
  }

  // @sol-invariant SCP-04 choke
  const scope: UnbrandedTenantScope = {
    tenant,
    tenantId: facts.tenantId,
    entry,
    // SCP-05. The default is a MEMBER and not an absence, which `ScopeAdmissionRequest.actor`
    // argues: every scope says whose authority opened it, and only `session.enterTenant` says
    // anything but the tenant's own.
    actor: request.actor ?? { kind: 'tenant' },
    admitted: disposition,
    expiresAt: facts.expiresAt,
    // SCP-04's mint, spelled as a method because `08-scope.md` spells it `scope.transaction(fn)`.
    // The annotation above is what types `plane` and `fn` here: inside an unannotated literal handed
    // to an assertion there is no contextual type, so this would have needed its own generic
    // signature written out, which is a second spelling of the one in `types/scope.ts`.
    transaction(plane, fn) {
      return openScopedTransaction({ ...facts, plane }, fn)
    },
  }
  // @sol-invariant-end SCP-04

  return scope as ActiveTenantScope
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
