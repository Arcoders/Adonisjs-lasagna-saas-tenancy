import { lazyLogger } from '../../observability/unpublished/lazy_logger.js'
import type { TenantModelContract } from '../../types/contracts.js'
import type {
  RefusalPermanence,
  TenantLifecycleDisposition,
  TenantRefusalReason,
} from '../../types/lifecycle.js'

/**
 * LIF-01: what a resolved tenant's state means, said once and without naming a transport.
 *
 * The frozen classifier returned `'serve' | 'reject-suspended' | 'reject-not-ready'`, and the two
 * refusal members were HTTP's two outcomes wearing a neutral-looking name: `reject-suspended` meant
 * 403 before the authorizer and `reject-not-ready` meant 503 after it. A background caller reading
 * that vocabulary could say "this is about HTTP, it is not for me" and be right, which is the excuse
 * `07-lifecycle.md` section 2 measured behind ten background sites that opened a tenant connection
 * with no lifecycle check at all. So the vocabulary splits in two: WHAT happened, which is the reason
 * and whether it can change, and WHAT A TRANSPORT DOES ABOUT IT, which is a map living beside each
 * transport. Nothing below mentions a status code, a queue or an exit code.
 *
 * WHY AN OBJECT RATHER THAN A STRING UNION, measured rather than taken from the invariant. LIF-01's
 * Mechanism says a union member "would let `if (disposition)` compile as always-true" and that "the
 * object makes a truthiness test a type error at the point of use". The first half is true, since
 * `strict-boolean-expressions` is enabled nowhere in this repository. The second half is FALSE, and
 * both forms were compiled under `strict` on 2026-11-01 to check: `if (d)` on this object union is
 * accepted exactly as it is on a string union, because every object is truthy and TypeScript says
 * nothing about it. The honest reason to carry an object is the one the Statement already gives and
 * the shape itself enforces: the permanence and the reason travel as DATA, so a transport switches on
 * `permanence` through a total `Record` and a new permanence is a compile error at every transport at
 * once, which a three-member string union cannot express without putting HTTP's answer in the name.
 *
 * THIS MODULE KEEPS THE HOME THE CARRY GAVE IT, under `middleware/`, and that is a wart rather than a
 * decision taken here: `24-layout.md` section 2 says a reviewer who wants a module elsewhere is asking
 * for a crosswalk change, which is a decision and not a layout edit. LIF-01 does not need the move, it
 * needs the content to stop naming a transport, so the move is left to whoever wants to take it.
 */

/**
 * THE VOCABULARY MOVED TO `types/lifecycle.ts` WITH LIF-02, and this paragraph is the pointer.
 *
 * `REFUSAL_PERMANENCE`, `TENANT_REFUSAL_REASONS` and the three types they carry are published from
 * `/types` now. The reason is ABI-08: LIF-02's `ActiveTenantScope` carries the disposition that
 * admitted it and is published, and a published signature reaching a declaration in another
 * entry's `unpublished/` half is the cross-entry class `DECISION-2026-10-01-cross-entry-class.md`
 * settled. What stayed here is the CLASSIFIER, because what a status means is a vocabulary every
 * entry may read while the function that decides is logic with one caller per transport.
 */

const SERVE: TenantLifecycleDisposition = { kind: 'serve' }

const refuse = (
  permanence: RefusalPermanence,
  reason: TenantRefusalReason
): TenantLifecycleDisposition => ({ kind: 'refuse', permanence, reason })

/**
 * The single, compile-time-exhaustive classifier. Every floor routes through it, so a new
 * `TenantStatus` cannot be added without deciding its disposition here: the `never` assignment in the
 * `default` branch turns an unhandled status into a COMPILE error.
 *
 * It takes the MODEL and not the bare status, because soft-deletion is an independent axis
 * (`isDeleted = deletedAt !== null`) that OUTRANKS status: a soft-deleted tenant is refused whatever
 * its status column says. A status-only classifier would stop refusing a soft-deleted-but-`active`
 * tenant, which is a real regression and is why the parameter is shaped this way.
 */
export function tenantLifecycleDisposition(
  t: Pick<TenantModelContract, 'status' | 'isDeleted'>
): TenantLifecycleDisposition {
  if (t.isDeleted) return refuse('permanent', 'soft-deleted')
  switch (t.status) {
    case 'active':
      return SERVE
    case 'suspended':
      return refuse('permanent', 'suspended')
    case 'deleted':
      return refuse('permanent', 'deleted-status')
    case 'provisioning':
      return refuse('retryable', 'provisioning')
    case 'failed':
      return refuse('retryable', 'failed')
    default: {
      // Compile-time exhaustiveness: adding a TenantStatus without a case above makes this
      // assignment fail to build, because the value stops being assignable to `never`.
      const _exhaustive: never = t.status
      void _exhaustive
      // Runtime backstop. `status: TenantStatus` is a compile-time type only: the column is an
      // unconstrained string, so legacy data, corruption or a rolling-deploy version skew can present
      // a value outside the tuple. FAIL CLOSED to a RETRYABLE refusal, which is the choice the frozen
      // floor made under the name `reject-not-ready` and is right for the same reason it was right
      // then. A rolling deploy is retryable and a corrupt row is not something to guess about.
      lazyLogger.warn(
        `[multitenancy] tenant lifecycle floor: unrecognized status "${String((t as { status?: unknown }).status)}", treating as retryable (fail-closed)`
      )
      return refuse('retryable', 'unrecognised-status')
    }
  }
}
