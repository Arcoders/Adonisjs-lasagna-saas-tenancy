import TenantNotReadyException from '../../exceptions/tenant_not_ready_exception.js'
import TenantSuspendedException from '../../exceptions/tenant_suspended_exception.js'
import { REFUSAL_PERMANENCE } from './tenant_lifecycle_disposition.js'
import type { RefusalPermanence } from './tenant_lifecycle_disposition.js'

/**
 * LIF-01's HTTP transport map: the first of three, and the only one with a caller today.
 *
 * It lives beside the HTTP middlewares rather than inside the classifier, because the classifier
 * naming a status code is the exact shape LIF-01 removes. The three maps are HTTP's, the job runner's
 * and the command runner's, and each is a total `Record` over `REFUSAL_PERMANENCE`, so adding a
 * permanence is a compile error at all three at once rather than a missing branch at the one nobody
 * opened.
 *
 * WHAT `gate` MEANS, and it is the half of the frozen behaviour that is easy to lose. The old floor
 * refused a suspended tenant BEFORE the membership and authorizer chain and a provisioning one AFTER
 * it, and that ordering is a real posture rather than a detail: a non-member probing a tenant must not
 * learn its provisioning or maintenance state, so the 503 waits until the caller has been shown to
 * belong. The ordering followed from the two refusal names in the frozen vocabulary, and those names
 * are gone, so it has to be carried by something. It is carried here, as data, beside the status it
 * belongs with.
 */
export type HttpRefusalOutcome = {
  /** The status a host sees. Documented here because the exception is what actually carries it. */
  readonly status: 403 | 503
  /** Where in the request the refusal is decided, which is a posture and not a detail. */
  readonly gate: 'before-authorizer' | 'after-authorizer'
  /** Built rather than thrown, so a caller decides whether to throw it or to answer some other way. */
  readonly exception: () => Error
}

export const HTTP_REFUSAL: Record<RefusalPermanence, HttpRefusalOutcome> = {
  permanent: {
    status: 403,
    gate: 'before-authorizer',
    exception: () => new TenantSuspendedException(),
  },
  retryable: {
    status: 503,
    gate: 'after-authorizer',
    exception: () => new TenantNotReadyException(),
  },
}

/**
 * The permanences HTTP decides before the authorizer, derived from the map rather than written twice.
 * A middleware reads this instead of comparing against `'permanent'`, so moving a permanence from one
 * gate to the other is one edit in the map above and not a search for every comparison.
 */
export const REFUSED_BEFORE_AUTHORIZER: readonly RefusalPermanence[] = REFUSAL_PERMANENCE.filter(
  (p) => HTTP_REFUSAL[p].gate === 'before-authorizer'
)
